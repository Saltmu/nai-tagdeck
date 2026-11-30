import 'fake-indexeddb/auto';
import { setNsfwClassifierForTest } from '../src/lib/nsfwCheck';

// 他の UI テストで ImageViewer を開いた際に実物の TensorFlow.js が jsdom 上で起動しないようにする。
// NSFW 判定自体のテスト（tests/nsfwCheck.test.tsx）では個別に分類器を差し替える。
setNsfwClassifierForTest(() => new Promise(() => {}));
