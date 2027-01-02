use oauth2::{
    basic::BasicClient, AuthType, AuthUrl, AuthorizationCode, ClientId, ClientSecret, CsrfToken,
    PkceCodeChallenge, RedirectUrl, RefreshToken, Scope, TokenResponse, TokenUrl,
};
use reqwest::{blocking::Client, Url};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, &'static str>;

fn callback(listener: TcpListener, state: &str) -> Result<String> {
    listener
        .set_nonblocking(true)
        .map_err(|_| "Cannot start sign-in.")?;
    let deadline = Instant::now() + Duration::from_secs(140);
    while Instant::now() < deadline {
        let Ok((mut stream, _)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(80));
            continue;
        };
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .map_err(|_| "Sign-in interrupted.")?;
        let mut line = String::new();
        if BufReader::new((&stream).take(8192))
            .read_line(&mut line)
            .is_err()
        {
            continue;
        }
        let Some(path) = line.strip_prefix("GET /?").and_then(|s| s.split_once(' ')) else {
            continue;
        };
        let Ok(url) = Url::parse(&format!("http://127.0.0.1/?{}", path.0)) else {
            continue;
        };
        let param = |name| {
            url.query_pairs()
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.into_owned())
        };
        if param("state").as_deref() != Some(state) {
            continue;
        }
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nReturn to Lode to check your calendar connection.");
        return param("code").ok_or("Sign-in declined.");
    }
    Err("Calendar sign-in timed out.")
}

fn run(input: Value) -> Result<Value> {
    let google = match input["provider"].as_str() {
        Some("google") => true,
        Some("outlook") => false,
        _ => return Err("Unknown provider."),
    };
    let (id, auth, token, scope) = if google {
        (
            option_env!("LODE_GOOGLE_CLIENT_ID"),
            "https://accounts.google.com/o/oauth2/v2/auth",
            "https://oauth2.googleapis.com/token",
            "https://www.googleapis.com/auth/calendar.events",
        )
    } else {
        (
            option_env!("LODE_MICROSOFT_CLIENT_ID"),
            "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com/common/oauth2/v2.0/token",
            "https://graph.microsoft.com/Calendars.ReadWrite",
        )
    };
    let id = id
        .filter(|s| !s.is_empty())
        .ok_or("Calendar sign-in is not configured in this build.")?;
    let mut client = BasicClient::new(ClientId::new(id.into()))
        .set_auth_uri(AuthUrl::new(auth.into()).unwrap())
        .set_token_uri(TokenUrl::new(token.into()).unwrap())
        .set_auth_type(AuthType::RequestBody);
    if google {
        let secret = option_env!("LODE_GOOGLE_DESKTOP_SECRET")
            .filter(|s| !s.is_empty())
            .ok_or("Missing Google desktop configuration.")?;
        client = client.set_client_secret(ClientSecret::new(secret.into()));
    }
    let http = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(18))
        .build()
        .map_err(|_| "Cannot start calendar client.")?;
    let tokens = if input["kind"] == "connect" {
        let listener =
            TcpListener::bind("127.0.0.1:0").map_err(|_| "Cannot listen for sign-in.")?;
        let address = listener
            .local_addr()
            .map_err(|_| "Missing local address.")?;
        let host = if google { "127.0.0.1" } else { "localhost" };
        let redirect = format!("http://{host}:{}/", address.port());
        let client = client.set_redirect_uri(RedirectUrl::new(redirect).unwrap());
        let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
        let request = client
            .authorize_url(CsrfToken::new_random)
            .set_pkce_challenge(challenge)
            .add_scope(Scope::new(scope.into()));
        let request = if google {
            request
                .add_scope(Scope::new(
                    "https://www.googleapis.com/auth/calendar.calendarlist.readonly".into(),
                ))
                .add_extra_param("access_type", "offline")
                .add_extra_param("prompt", "consent")
        } else {
            request
                .add_scope(Scope::new("offline_access".into()))
                .add_extra_param("prompt", "select_account")
        };
        let (url, state) = request.url();
        open::that(url.as_str()).map_err(|_| "Cannot open browser.")?;
        let code = callback(listener, state.secret())?;
        client
            .exchange_code(AuthorizationCode::new(code))
            .set_pkce_verifier(verifier)
            .request(&http)
    } else {
        let refresh = input["refresh"]
            .as_str()
            .ok_or("Connect the calendar first.")?;
        client
            .exchange_refresh_token(&RefreshToken::new(refresh.into()))
            .request(&http)
    }
    .map_err(|_| "Calendar authorization failed. Check your connection or reconnect.")?;
    let refresh = tokens
        .refresh_token()
        .map(|t| t.secret().as_str())
        .or(input["refresh"].as_str())
        .ok_or("Reconnect and allow offline access.")?;
    if input["kind"] == "connect" {
        return Ok(json!({"refresh":refresh}));
    }
    let result = calendar(&http, google, tokens.access_token().secret(), &input);
    Ok(match result {
        Ok(data) => json!({"refresh":refresh,"data":data}),
        Err(message) => json!({"refresh":refresh,"failure":message}),
    })
}

fn calendar(http: &Client, google: bool, access: &str, input: &Value) -> Result<Value> {
    let list = input["kind"] == "list";
    let discovery = input["kind"] == "calendars";
    let mut url = Url::parse(match (google, discovery) {
        (true, true) => "https://www.googleapis.com/calendar/v3/users/me/calendarList",
        (true, false) => "https://www.googleapis.com/calendar/v3/calendars",
        (false, _) => "https://graph.microsoft.com/v1.0/me/calendars",
    })
    .unwrap();
    if !discovery {
        let id = input["calendar"]
            .as_str()
            .filter(|s| !matches!(*s, "" | "." | ".."))
            .ok_or("Missing calendar ID.")?;
        url.path_segments_mut()
            .unwrap()
            .push(id)
            .push(if list && !google {
                "calendarView"
            } else {
                "events"
            });
    }
    if let Some(page) = input["page"].as_str() {
        if google {
            url.query_pairs_mut().append_pair("pageToken", page);
        } else {
            let next = Url::parse(page).map_err(|_| "Invalid calendar page.")?;
            if next.origin() != url.origin() || next.path() != url.path() {
                return Err("Invalid calendar page.");
            }
            url.set_query(next.query());
        }
    }
    let request = match input["kind"].as_str() {
        Some("calendars") => {
            if google {
                url.query_pairs_mut().append_pair("minAccessRole", "reader");
            }
            http.get(url)
        }
        Some("list") if !google && input["page"].is_string() => http.get(url),
        Some("list") => {
            let start = input["start"].as_str().ok_or("Missing start.")?;
            let end = input["end"].as_str().ok_or("Missing end.")?;
            if google {
                url.query_pairs_mut().extend_pairs([("timeMin",start),("timeMax",end),("singleEvents","true"),("orderBy","startTime"),("maxResults","250"),("fields","nextPageToken,items(id,recurringEventId,etag,summary,start,end,location,attendees(displayName,email),hangoutLink,status)")]);
            } else {
                url.query_pairs_mut().extend_pairs([("startDateTime",start),("endDateTime",end),("$top","250"),("$orderby","start/dateTime"),("$select","id,seriesMasterId,subject,start,end,isAllDay,isCancelled,attendees,location,onlineMeeting")]);
            }
            http.get(url)
        }
        Some("create") => http.post(url).json(&input["body"]),
        Some("edit" | "master") => {
            let id = input["id"]
                .as_str()
                .filter(|s| !matches!(*s, "" | "." | ".."))
                .ok_or("Missing event ID.")?;
            url.path_segments_mut().unwrap().push(id);
            if input["kind"] == "master" {
                http.get(url)
            } else {
                http.patch(url)
                    .header(
                        "If-Match",
                        input["etag"].as_str().ok_or("Refresh before editing.")?,
                    )
                    .json(&input["body"])
            }
        }
        _ => return Err("Unknown calendar action."),
    };
    let response = request
        .bearer_auth(access)
        .send()
        .map_err(|_| "Network error. Refresh before retrying.")?;
    if !response.status().is_success() {
        return Err("Calendar request failed. Refresh and check editing permissions.");
    }
    if !list && !discovery && input["kind"] != "master" {
        return Ok(Value::Null);
    }
    serde_json::from_reader(response.take(3_800_000))
        .map_err(|_| "Invalid or oversized calendar response.")
}

fn main() {
    let result = serde_json::from_reader(std::io::stdin())
        .map_err(|_| "Invalid request.")
        .and_then(run);
    println!(
        "{}",
        match result {
            Ok(data) => json!({"result":data}),
            Err(message) => json!({"error":message}),
        }
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ignores_wrong_state() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        for state in ["wrong", "right"] {
            let mut socket = std::net::TcpStream::connect(addr).unwrap();
            write!(socket, "GET /?state={state}&code={state} HTTP/1.1\r\n\r\n").unwrap();
        }
        assert_eq!(callback(listener, "right").unwrap(), "right");
    }
}
