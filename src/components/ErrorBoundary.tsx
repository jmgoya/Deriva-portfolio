import { Component, type ReactNode } from 'react'

interface Props { children: ReactNode }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{
          position: 'fixed', inset: 0, background: '#0f0f1a',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'monospace', color: '#f87171', padding: 32,
        }}>
          <div style={{ maxWidth: 640 }}>
            <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 16 }}>
              Error de render
            </div>
            <pre style={{
              background: '#1e1e2e', padding: 16, borderRadius: 8,
              fontSize: 13, overflow: 'auto', color: '#fca5a5', whiteSpace: 'pre-wrap',
            }}>
              {this.state.error.message}
              {'\n\n'}
              {this.state.error.stack}
            </pre>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
