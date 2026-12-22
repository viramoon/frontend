import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { readLibrary } from '../../api/libraryWeb';
import { requestStatus } from '../../api/adminWeb';
import { LibraryReader } from './LibraryReader';

export default function ResearchLibraryPage() {
  const [search, setSearch] = useSearchParams();
  const query = useQuery({
    queryKey: ['research', 'web', 'library'],
    queryFn: ({ signal }) => readLibrary(signal),
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const refresh = () => void query.refetch();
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
  return (
    <LibraryReader
      library={query.data}
      selected={search.get('view')}
      select={(id) => {
        const next = new URLSearchParams(search);
        next.set('view', id);
        setSearch(next);
      }}
      refresh={refresh}
      refreshing={query.isFetching}
    />
  );
}
