export function offlineNextStep(input: { local: boolean; connected: boolean; downloaded: boolean; pending: number; ready: boolean; revoked: boolean; canSync: boolean }) {
  if (input.revoked) return 'revoked'
  if (input.pending > 0) {
    if (!input.connected || !input.canSync) return 'wait'
    return input.ready ? 'sync' : 'review'
  }
  if (!input.downloaded) return input.connected && !input.local ? 'download' : 'no-copy'
  return input.local ? 'local' : 'prepared'
}
