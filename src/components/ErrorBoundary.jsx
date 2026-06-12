import { Component } from 'react'

export default class ErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="card p-6 text-center">
          <div className="text-3xl mb-2">💥</div>
          <div className="font-bold">Une erreur d'affichage est survenue</div>
          <div className="text-sm text-muted mt-1">{String(this.state.error?.message || this.state.error)}</div>
          <button className="btn-green mt-4" onClick={() => this.setState({ error: null })}>Réessayer</button>
        </div>
      )
    }
    return this.props.children
  }
}
