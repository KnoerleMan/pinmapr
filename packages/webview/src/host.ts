import type { HostMessage, WebviewMessage } from '@pinmapr/model';

interface VsCodeApi {
  postMessage(message: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const api: VsCodeApi =
  typeof acquireVsCodeApi === 'function'
    ? acquireVsCodeApi()
    : { postMessage: (m) => console.log('post', m) };

export const post = (message: WebviewMessage) => api.postMessage(message);

export function onHostMessage(handler: (message: HostMessage) => void): void {
  window.addEventListener('message', (e: MessageEvent<HostMessage>) => handler(e.data));
}
