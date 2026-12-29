"use client";

import { Component, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { failed: boolean };

export class ClientErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="card space-y-3 p-5">
          <p className="font-medium">This screen hit a snag.</p>
          <p className="text-sm text-[var(--ink-soft)]">
            Your tasks are still saved in this browser. Try again, or go Home.
          </p>
          <button type="button" className="btn work" onClick={() => this.setState({ failed: false })}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
