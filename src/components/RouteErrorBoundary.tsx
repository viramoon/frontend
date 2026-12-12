import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; resetKey: string };
type State = { failure: 'render' | 'preload' | null };

// Vite rethrows the same error after notifying the entry point. Keep the
// original error private and distinguish it from unrelated render failures.
const preloadErrors = new WeakSet<Error>();

export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { failure: null };

  static recordPreloadError({ payload }: VitePreloadErrorEvent) {
    if (payload instanceof Error) preloadErrors.add(payload);
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      failure:
        error instanceof Error && preloadErrors.has(error)
          ? 'preload'
          : 'render',
    };
  }

  componentDidUpdate(previousProps: Props, previousState: State) {
    if (
      previousState.failure &&
      this.state.failure &&
      previousProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ failure: null });
    }
  }

  private retry = () => {
    // React.lazy caches a rejected import. Only an explicit user action may
    // reload the document and discover the current deployment's asset URLs.
    if (this.state.failure === 'preload') window.location.reload();
    else this.setState({ failure: null });
  };

  render() {
    if (!this.state.failure) return this.props.children;
    const reload = this.state.failure === 'preload';

    return (
      <section className="feedback fault" aria-label="页面错误">
        <div role="alert">
          <h1 className="terminal-title">此页面暂时无法显示</h1>
          <p>
            {reload
              ? '页面资源加载失败。请检查网络后重新加载，或使用导航前往其他页面。'
              : '你可以重试此页面，或使用导航前往其他页面。'}
          </p>
        </div>
        <button type="button" className="refresh" onClick={this.retry}>
          {reload ? '重新加载页面' : '重试此页面'}
        </button>
      </section>
    );
  }
}
