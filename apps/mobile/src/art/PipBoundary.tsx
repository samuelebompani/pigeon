import React from 'react';

type Props = { resetKey: string; fallback: React.ReactNode; onError: (error: Error) => void; children: React.ReactNode };

/** A broken animation must never take the screen down: show the still picture instead. */
export class PipBoundary extends React.Component<Props, { brokenKey: string | null }> {
  state: { brokenKey: string | null } = { brokenKey: null };

  static getDerivedStateFromError() {
    return { brokenKey: '' };
  }

  componentDidCatch(error: Error) {
    this.setState({ brokenKey: this.props.resetKey });
    this.props.onError(error);
  }

  componentDidUpdate() {
    const { brokenKey } = this.state;
    if (brokenKey && brokenKey !== this.props.resetKey) this.setState({ brokenKey: null });
  }

  render() {
    return this.state.brokenKey === null ? this.props.children : this.props.fallback;
  }
}
