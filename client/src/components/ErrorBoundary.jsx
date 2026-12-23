import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected UI error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-main">
          <div className="card">
            <h1 className="card-title">Something went wrong</h1>
            <p className="muted">{this.state.message}</p>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
