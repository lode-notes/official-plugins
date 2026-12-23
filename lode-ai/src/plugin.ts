import { mount, unmount } from 'svelte';
import PluginAi from './PluginAi.svelte';
import AiConnectionSettings from './AiConnectionSettings.svelte';
import LocalMcpSettings from './LocalMcpSettings.svelte';
import type { AiChatView, AiConnectionHost, McpView } from './host';

function withStyles(root: HTMLElement, css: string, render: () => Record<string, unknown>) {
  const component = render();
  const style = root.ownerDocument.createElement('style');
  style.textContent = css;
  root.ownerDocument.head.append(style);
  return () => {
    style.remove();
    void unmount(component);
  };
}

export function mountChat(root: HTMLElement, view: AiChatView, css: string) {
  return withStyles(root, css, () => mount(PluginAi, { target: root, props: view }));
}

export function mountSettings(root: HTMLElement, host: AiConnectionHost, css: string) {
  return withStyles(root, css, () => mount(AiConnectionSettings, { target: root, props: { host, setup: true } }));
}

export function mountMcp(root: HTMLElement, view: McpView, css: string) {
  return withStyles(root, css, () => mount(LocalMcpSettings, { target: root, props: { view } }));
}
