import { Navigate, useLocation } from 'react-router-dom';

export function ResearchReplayRedirect() {
  const { pathname, search, hash } = useLocation();
  const params = new URLSearchParams(search);
  params.set('research', 'replay');
  return <Navigate replace to={{ pathname, search: `?${params}`, hash }} />;
}
