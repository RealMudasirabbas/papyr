import { useEffect } from 'react';
import { useRouter } from './router';
import { UiProvider, useUi } from './ui';
import { openedByShare, takeSharedFiles } from './shareInbox';
import { importFiles } from './scan';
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
  const ui = useUi();
  useEffect(() => {
    requestPersistentStorage();
    // opened from another app's Share menu: turn the shared photos/PDFs into a document
    if (openedByShare()) {
      (async () => {
        const files = await takeSharedFiles();
        if (!files.length) return;
        const doc = await ui.run('Adding the shared files…', (step) => importFiles(files, undefined, step));
        if (doc) nav.go({ name: 'doc', docId: doc.id });
      })();
    }
  }, []);
  switch (route.name) {
    case 'camera':
      // one camera screen for the whole scanning session (it keeps running while pages are added)
      return <Camera key="camera" nav={nav} docId={route.docId} />;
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
