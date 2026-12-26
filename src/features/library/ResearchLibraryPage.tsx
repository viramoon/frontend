import { useSearchParams } from 'react-router-dom';
import type { ResearchLibrary } from '../../api/generated/types.gen';
import { useResearchLibrary } from '../../hooks/useResearchLibrary';
import { useStudyLink } from '../../hooks/useStudyLink';
import { sameCard } from '../../api/studyCards';
import { requestStatus } from '../../api/adminWeb';
import { LibraryReader } from './LibraryReader';
import { LibrarySummaryPanel } from './LibrarySummaryPanel';

// Web publishes to whole seconds and restores archived timestamps on rollback.
// Query structurally shares unchanged snapshots. Rebuild the reader only when
// the verified object actually changes. No private data is kept alive by keys.
const snapshots = new WeakMap<ResearchLibrary, number>();
let serial = 0;
function snapshotKey(library: ResearchLibrary) {
  const existing = snapshots.get(library);
  if (existing !== undefined) return existing;
  snapshots.set(library, ++serial);
  return serial;
}

export default function ResearchLibraryPage() {
  const [search, setSearch] = useSearchParams();
  const query = useResearchLibrary();
  const { target, lost } = useStudyLink();
  const refresh = () => void query.refetch();
  const selectEntry = (id: string) => {
    const next = new URLSearchParams(search);
    next.set('view', id);
    setSearch(next);
  };
  if (query.isPending || query.isError || !query.data) {
    const status = requestStatus(query.error);
    return (
      <section className="library lib-message">
        <h1>研究与战绩</h1>
        <p role={query.isError ? 'alert' : 'status'}>
          {query.isPending
            ? '正在读取研究资料…'
            : query.isError
              ? status === 401 || status === 403
                ? '会话已失效或没有研究权限。'
                : status === 404
                  ? '当前 Web 版本尚未提供研究资料库。'
                  : '暂时无法读取研究资料，请检查快照后重试。'
              : '研究资料库尚未配置。请在 Web 服务设置私有快照路径。'}
        </p>
        {!query.isPending && (
          <button type="button" onClick={refresh} disabled={query.isFetching}>
            重新读取
          </button>
        )}
      </section>
    );
  }
  const link = target?.page === 'library' ? target : undefined;
  if (
    lost ||
    (link &&
      !query.data.cards?.some(
        (c) =>
          sameCard(c, link.card) &&
          [...c.documents, ...c.tables].includes(link.entry),
      ))
  )
    return (
      <section className="library lib-message">
        <h1>研究与战绩</h1>
        <p role="alert">同版研究卡或原件不可读。不会替换为其他版本。</p>
        <button type="button" onClick={refresh}>
          重新读取
        </button>
        <button type="button" onClick={() => setSearch({})}>
          查看当前目录
        </button>
      </section>
    );
  return (
    <>
      <LibraryReader
        key={snapshotKey(query.data)}
        library={query.data}
        selected={link?.entry ?? search.get('view')}
        linked={link?.card}
        select={selectEntry}
        refresh={refresh}
        refreshing={query.isFetching}
      />
      <LibrarySummaryPanel onOpenEntry={selectEntry} />
    </>
  );
}
