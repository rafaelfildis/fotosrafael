import Gallery from '@/components/Gallery';
import Login from '@/components/Login';
import { hasSession } from '@/lib/session';

export default async function Page() {
  return (await hasSession()) ? <Gallery /> : <Login />;
}
