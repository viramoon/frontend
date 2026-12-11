import { DataState } from '../../components/TerminalStates';

export function Blog() {
  return (
    <section className="simple-page">
      <h1>博客</h1>
      <DataState kind="empty" title="暂无文章" illustrated />
    </section>
  );
}
