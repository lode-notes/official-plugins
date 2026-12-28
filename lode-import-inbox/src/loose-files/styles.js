export const styles = `
.lode-loose-files {
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 0.75rem;
  color: var(--text);
}
.lode-loose-files h2, .lode-loose-files h3 {
  overflow-wrap: anywhere;
  font-size: 1rem;
  margin: 0.65rem 0;
}
.lode-loose-files .loose-files-toolbar, .lode-loose-files .loose-files-pins {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.lode-loose-files [hidden] { display: none; }
.lode-loose-files button {
  padding: 0.25rem 0.45rem;
  border: 1px solid var(--line);
  border-radius: var(--lode-control-radius, 4px);
  overflow-wrap: anywhere;
}
.lode-loose-files button:hover:not(:disabled) { background: var(--highlight); }
.lode-loose-files .loose-files-list { list-style: none; padding: 0; margin: 0 0 0.5rem; }
.lode-loose-files li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  border-bottom: 1px solid var(--line);
  padding: 0.3rem 0;
}
.lode-loose-files .loose-files-name { flex: 1 1 8rem; overflow-wrap: anywhere; min-width: 0; }
.lode-loose-files .loose-files-preview { border: 1px solid var(--line); padding: 0.5rem; }
.lode-loose-files .loose-files-preview pre { max-height: 35vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.lode-loose-files .loose-files-preview img { display: block; max-width: 100%; max-height: 35vh; margin-top: 0.5rem; }
.lode-loose-files .loose-files-status {
  position: sticky;
  top: 0;
  background: var(--paper);
  overflow-wrap: anywhere;
  margin: 0;
}
.lode-loose-files .loose-files-status:not(:empty) { padding: 0.35rem 0; }
`;
