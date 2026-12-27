import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('CRM ErrorBoundary caught error:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            margin: '32px auto',
            maxWidth: 520,
            padding: 24,
            borderRadius: 16,
            background: '#ffffff',
            border: '1px solid #fecaca',
            boxShadow: '0 10px 30px -12px rgba(15, 23, 42, 0.12)',
            textAlign: 'center',
          }}
          role="alert"
        >
          <div
            style={{
              width: 44,
              height: 44,
              margin: '0 auto 12px',
              borderRadius: 12,
              background: '#fef2f2',
              color: '#dc2626',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AlertTriangle size={22} />
          </div>
          <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
            Something went wrong on this page
          </h2>
          <p style={{ margin: '0 0 16px', fontSize: 13.5, color: '#475569' }}>
            {this.state.errorMessage}
          </p>
          <Button variant="primary" size="sm" onClick={this.handleReset}>
            <RotateCcw size={14} />
            <span>Return to Overview</span>
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
