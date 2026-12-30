import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Siya Chiya UI error boundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF8F4] text-[#231710] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-xl border border-[#E6DEC8] p-8 text-center space-y-4">
            <p className="text-xs font-medium text-[#2D5A3D]">Siya Chiya · Birgunj</p>
            <h1 className="font-serif text-2xl font-semibold">Something interrupted your screen</h1>
            <p className="text-sm text-[#6B584B]">
              Your tea bag is safely saved on this device. Tap below to refresh and continue ordering.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Siya Chiya
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
