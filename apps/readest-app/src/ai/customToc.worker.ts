import { reSplitChapters } from './customToc';

self.addEventListener('message', (event: MessageEvent<{ fullText: string; pattern: string }>) => {
  self.postMessage(reSplitChapters(event.data.fullText, event.data.pattern));
});
