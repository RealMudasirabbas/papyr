import { useEffect } from 'react';
import { useRouter } from './router';
import { UiProvider } from './ui';
import { requestPersistentStorage } from './lib/db';
import { Library } from './screens/Library';
import { Camera } from './screens/Camera';
import { Crop } from './screens/Crop';
import { DocumentView } from './screens/DocumentView';
import { PageView } from './screens/PageView';
import { Annotate } from './screens/Annotate';
import { Tools } from './screens/Tools';

function Screens() {
  const [route, nav] = useRouter();
  useEffect(() => {
    requestPersistentStorage();
  }, []);
  switch (route.name) {
    case 'camera':
      return <Camera key={route.docId ?? 'new'} nav={nav} docId={route.docId} />;
    case 'crop':
      return <Crop key={route.pageId} nav={nav} docId={route.docId} pageId={route.pageId} fromCamera={route.fromCamera} />;
    case 'doc':
      return <DocumentView key={route.docId} nav={nav} docId={route.docId} />;
    case 'page':
      return <PageView key={route.pageId} nav={nav} docId={route.docId} pageId={route.pageId} />;
    case 'annotate':
      return <Annotate key={route.pageId} nav={nav} docId={route.docId} pageId={route.pageId} />;
    case 'tools':
      return <Tools nav={nav} />;
    default:
      return <Library nav={nav} />;
  }
}

export default function App() {
  return (
    <UiProvider>
      <div className="app">
        <Screens />
      </div>
    </UiProvider>
  );
}
