// SPDX-License-Identifier: MIT

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::io::{self, Read, Write};
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

type TerminalResult<T> = Result<T, Box<dyn std::error::Error>>;
type Master = Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>;

fn size(cols: u16, rows: u16) -> TerminalResult<PtySize> {
    if !(2..=500).contains(&cols) || !(1..=300).contains(&rows) {
        return Err("Invalid terminal dimensions.".into());
    }
    Ok(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    })
}

#[cfg(windows)]
fn shell() -> TerminalResult<CommandBuilder> {
    let executable = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .ok_or("Could not locate the Windows system directory.")?
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut command = CommandBuilder::new(executable);
    command.args(["-NoLogo", "-NoProfile"]);
    Ok(command)
}

#[cfg(unix)]
fn shell() -> TerminalResult<CommandBuilder> {
    let configured = PathBuf::from(CommandBuilder::new_default_prog().get_shell());
    let executable = if configured.is_absolute() {
        configured
    } else {
        PathBuf::from("/bin/sh")
    };
    let mut command = CommandBuilder::new(executable);
    command.arg("-i");
    command.env("TERM", "xterm-256color");
    Ok(command)
}

fn requests(master: Master, mut writer: impl Write) -> TerminalResult<()> {
    let mut input = io::stdin().lock();
    let mut operation = [0];
    while input.read(&mut operation)? != 0 {
        let mut parameters = [0; 4];
        input.read_exact(&mut parameters)?;
        match operation[0] {
            b'w' => {
                let length = u32::from_le_bytes(parameters) as usize;
                if length > 1024 * 1024 {
                    return Err("Terminal input exceeds 1 MiB.".into());
                }
                let mut bytes = vec![0; length];
                input.read_exact(&mut bytes)?;
                writer.write_all(&bytes)?;
                writer.flush()?;
            }
            b'r' => {
                let [a, b, c, d] = parameters;
                let dimensions = size(u16::from_le_bytes([a, b]), u16::from_le_bytes([c, d]))?;
                if let Some(master) = master.lock().unwrap().as_ref() {
                    master.resize(dimensions)?;
                }
            }
            _ => return Err("Unknown terminal operation.".into()),
        }
    }
    Ok(())
}

fn run() -> TerminalResult<()> {
    let mut args = std::env::args().skip(1);
    let cols = args.next().ok_or("Missing terminal columns.")?.parse()?;
    let rows = args.next().ok_or("Missing terminal rows.")?.parse()?;
    let pair = native_pty_system().openpty(size(cols, rows)?)?;
    let mut reader = pair.master.try_clone_reader()?;
    let mut writer = pair.master.take_writer()?;
    let mut command = shell()?;
    command.cwd(std::env::current_dir()?);
    let mut child = pair.slave.spawn_command(command)?;
    drop(pair.slave);

    let master = Arc::new(Mutex::new(Some(pair.master)));
    let input_master = master.clone();
    let (stop, stopping) = mpsc::channel();
    std::thread::spawn(move || {
        if let Err(error) = requests(input_master, &mut writer) {
            eprintln!("Terminal input stopped: {error}");
        }
        let _ = stop.send(());
    });
    std::thread::spawn(move || {
        while let Ok(None) = child.try_wait() {
            if stopping.recv_timeout(Duration::from_millis(100))
                != Err(mpsc::RecvTimeoutError::Timeout)
            {
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
        }
        let master = master.lock().unwrap().take();
        drop(master);
    });

    let mut output = io::stdout().lock();
    let mut buffer = [0; 16 * 1024];
    loop {
        match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => {
                output.write_all(&buffer[..count])?;
                output.flush()?;
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) if error.kind() == io::ErrorKind::BrokenPipe => break,
            Err(error) => return Err(error.into()),
        }
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
