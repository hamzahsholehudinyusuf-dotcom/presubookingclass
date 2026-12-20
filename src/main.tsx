import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './theme.css'

// Menampilkan pesan error di layar (bukan halaman putih) bila terjadi masalah saat memuat.
class Boundary extends React.Component<{ children: React.ReactNode }, { error: string }> {
  state = { error: '' }
  static getDerivedStateFromError(e: unknown) { return { error: String((e as Error)?.message ?? e) } }
  render() {
    return this.state.error
      ? <pre style={{ padding: 24, whiteSpace: 'pre-wrap', font: '13px monospace' }}>Terjadi kesalahan: {this.state.error}</pre>
      : this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </React.StrictMode>,
)
