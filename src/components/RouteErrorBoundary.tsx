import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; resetKey: string };
type State = { failed: boolean };

export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidUpdate(previousProps: Props, previousState: State) {
    if (
      previousState.failed &&
      this.state.failed &&
      previousProps.resetKey !== this.props.resetKey
    ) {
      this.retry();
    }
  }

  private retry = () => this.setState({ failed: false });

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <section className="feedback fault" aria-label="页面错误">
        <div role="alert">
          <h1 className="terminal-title">此页面暂时无法显示</h1>
          <p>你可以重试此页面，或使用导航前往其他页面。</p>
        </div>
        <button type="button" className="refresh" onClick={this.retry}>
          重试此页面
        </button>
      </section>
    );
  }
}
