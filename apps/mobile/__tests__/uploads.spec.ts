import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The phone's storage; it outlives the app. */
const disk = new Map<string, string>();
let reply: () => Promise<{ status: number; body: string }>;
let sent: Array<{ uri: string; parameters: Record<string, string>; business: string }>;

vi.mock('expo-file-system', () => ({
  documentDirectory: 'file:///doc/',
  cacheDirectory: 'file:///cache/',
  FileSystemUploadType: { MULTIPART: 1 },
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (path: string) => {
    if (!disk.has(path)) throw new Error('no such file');
    return disk.get(path);
  },
  writeAsStringAsync: async (path: string, text: string) => void disk.set(path, text),
  readDirectoryAsync: async (dir: string) => [...new Set([...disk.keys()].filter((k) => k.startsWith(dir)).map((k) => k.slice(dir.length).split('/')[0]!))],
  deleteAsync: async (path: string) => [...disk.keys()].filter((k) => k.startsWith(path)).forEach((k) => disk.delete(k)),
  copyAsync: async ({ from, to }: { from: string; to: string }) => void disk.set(to, disk.get(from)!),
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    disk.set(to, disk.get(from)!);
    disk.delete(from);
  },
  getInfoAsync: async (path: string) => ({ exists: disk.has(path), size: Number(disk.get(path) ?? 0) }),
  uploadAsync: async (_url: string, uri: string, o: { parameters: Record<string, string>; headers: Record<string, string> }) => {
    sent.push({ uri, parameters: o.parameters, business: o.headers['x-business-id']! });
    return reply();
  },
}));
const picture = (width: number, height: number): unknown => ({
  width, height,
  saveAsync: async () => {
    disk.set('file:///cache/made.jpg', '400000');
    made.push([width, height]);
    return { uri: 'file:///cache/made.jpg' };
  },
});
let made: number[][];
vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (from: string | { width: number; height: number }) => ({
      renderAsync: async () => (typeof from === 'string' ? picture(3000, 4000) : from),
      resize: ({ height }: { height?: number }) => ({ renderAsync: async () => picture(1800, height!) }),
    }),
  },
}));
vi.mock('react-native', () => ({ Keyboard: {} }));

const session = { accessToken: 't', businessId: 'b1', businessName: 'B', email: 'o@example.test' };
/** Opens the app: everything it held in memory is gone, the storage is not. */
async function openApp(who = session) {
  vi.resetModules();
  const store = await import('../src/api/mobile-store');
  store.setCurrentSession(who);
  return import('../src/shop/uploads');
}
const taken = () => sent.map((s) => [s.parameters.entityId, s.uri.split('/').pop()]);
const works = async () => ({ status: 201, body: JSON.stringify({ success: true, data: { id: 'f1' } }) });
const offline = () => Promise.reject(new Error('no internet'));
const draft = { owner: 'draft', onBill: false };
const pdf = { uri: 'file:///cache/a.pdf', name: 'बिल 12#.pdf', mimeType: 'application/pdf' };
const photo = { uri: 'file:///cache/p.jpg', name: 'Photo-1.jpg', mimeType: 'image/jpeg' };
const copies = () => [...disk.keys()].filter((k) => k.startsWith('file:///doc/bill-files/') && !k.endsWith('index.json'));

beforeEach(() => {
  disk.clear();
  disk.set(pdf.uri, '5000');
  disk.set(photo.uri, '4000000');
  sent = [];
  made = [];
  reply = works;
});

describe('photos and PDFs on their way to the server', () => {
  it('waits for the bill to be saved, makes a large photo lighter and keeps its shape', async () => {
    const app = await openApp();
    await app.startUploads('http://x', () => {});
    await app.addUploads(draft, [pdf, photo], 0);
    expect(sent).toEqual([]);
    expect(made).toEqual([[1800, 2400]]);
    // The camera's own copy is gone; the app's copies are there.
    expect(disk.has(photo.uri)).toBe(false);
    expect(copies()).toHaveLength(2);
    await app.billSaved('draft', 's1');
    await vi.waitFor(() => expect(taken()).toEqual([['s1', 'बिल-12-.pdf'], ['s1', 'Photo-1.jpg']]));
  });

  it('keeps a photo through no internet and a closed app, and sends it when opened again', async () => {
    reply = offline;
    let app = await openApp();
    await app.startUploads('http://x', () => {});
    await app.addUploads({ owner: 's1', onBill: true }, [photo], 0);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(copies()).toHaveLength(1);

    reply = works;
    app = await openApp();
    const told = vi.fn();
    await app.startUploads('http://x', told);
    await vi.waitFor(() => expect(told).toHaveBeenCalledOnce());
    expect(taken()).toEqual([['s1', 'Photo-1.jpg'], ['s1', 'Photo-1.jpg']]);

    await vi.waitFor(() => expect(JSON.parse(disk.get('file:///doc/bill-files/index.json')!).uploads).toEqual([]));
    app = await openApp();
    await app.startUploads('http://x', () => {});
    expect(copies()).toEqual([]);
    expect(sent).toHaveLength(2);
  });

  it('keeps a draft’s photos through a closed app, and does not send them early', async () => {
    let app = await openApp();
    await app.startUploads('http://x', () => {});
    await app.addUploads(draft, [photo], 0);
    app = await openApp();
    await app.startUploads('http://x', () => {});
    expect(sent).toEqual([]);
    expect(copies()).toHaveLength(1);
    await app.billSaved('draft', 's1');
    await vi.waitFor(() => expect(taken()).toEqual([['s1', 'Photo-1.jpg']]));
  });

  it('never sends one shop’s photo under another shop or person', async () => {
    reply = offline;
    let app = await openApp();
    await app.startUploads('http://x', () => {});
    await app.addUploads({ owner: 's1', onBill: true }, [photo], 0);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    sent = [];
    reply = works;
    for (const other of [{ ...session, businessId: 'b2' }, { ...session, email: 'other@example.test' }]) {
      app = await openApp(other);
      await app.startUploads('http://x', () => {});
      await new Promise((done) => setTimeout(done, 5));
      expect(sent).toEqual([]);
    }
    app = await openApp();
    await app.startUploads('http://x', () => {});
    await vi.waitFor(() => expect(sent.map((s) => s.business)).toEqual(['b1']));
  });

  it('stops trying a file the server refuses, and remembers which bill the camera was opened for', async () => {
    reply = async () => ({ status: 409, body: JSON.stringify({ success: false, error: { code: 'CONFLICT', message: 'Ten files at most' } }) });
    let app = await openApp();
    await app.startUploads('http://x', () => {});
    await app.addUploads({ owner: 's1', onBill: true }, [pdf], 0);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    app.sendAgain();
    await app.setChoosing(draft);
    expect(sent).toHaveLength(1);
    app = await openApp();
    expect(await app.startUploads('http://x', () => {})).toEqual(draft);
    expect(sent).toHaveLength(1);
  });
});
