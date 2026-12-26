import { countFiles, fileSize, filesLeft, inPageOrder, type BillFileInfo } from '@vyavora/contracts';
import { Camera, FileText, Image as ImageIcon, Images, X } from 'lucide-react-native';
import { useCallback, useContext, useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { palette, themed } from '../theme';
import { InViewContext } from './motion';
import { openPdf, pickFiles, savedFileUri, type FileSource } from './pick-files';
import { Btn, Card, Header, IconBtn, Notice, styles as ui } from './ui';
import { addUploads, dropUpload, isWaiting, sendAgain, setChoosing, uriOf, useUploads, type FileOwner, type Upload } from './uploads';
import { SectionContext, errorText, useShop } from './use-shop';

/** Files chosen for a bill that is not saved yet. They are sent once it is. */
export function DraftFiles({ draftKey }: { draftKey: string }): ReactElement {
  const files = useUploads(draftKey);
  const count = files.filter((u) => u.state !== 'REFUSED').length;
  return (
    <Card title="Photos and PDFs">
      <Uploads files={files} />
      <AddFiles owner={{ owner: draftKey, to: 'DRAFT' }} count={count} />
      {count > 0 && <Text style={ui.rowSub}>These are added when you save the bill.</Text>}
    </Card>
  );
}

/** The files of a saved bill or a paper bill: add, open, remove. */
export function BillFiles({ of, saved }: { of: FileOwner; saved: BillFileInfo[] }): ReactElement {
  const { api, apiBaseUrl, changed } = useShop();
  const uploads = useUploads(of.owner);
  const [photo, setPhoto] = useState<{ uri: string; name: string } | null>(null);
  const [removed, setRemoved] = useState<BillFileInfo | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  // A sent file is shown from here until the bill, loaded again, has it.
  useEffect(() => {
    uploads.filter((u) => u.sent && saved.some((f) => f.id === u.sent!.id)).forEach((u) => dropUpload(u.key));
  }, [uploads, saved]);
  const onBill = (id: string) => saved.some((f) => f.id === id);
  const shown = uploads.filter((u) => !(u.sent && onBill(u.sent.id)));
  const waiting = shown.filter(isWaiting).length;
  const failed = shown.find((u) => u.state === 'FAILED');
  const count = saved.length + shown.filter((u) => u.state !== 'REFUSED').length;

  const act = async (id: string, work: () => Promise<void>, problem: string) => {
    if (busy) return;
    setBusy(id);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(`${problem} ${errorText(e)}`);
    } finally {
      setBusy('');
    }
  };
  const open = (file: BillFileInfo) =>
    act(file.id, async () => {
      const uri = await savedFileUri(apiBaseUrl, file);
      if (file.kind === 'pdf') await openPdf(uri);
      else setPhoto({ uri, name: file.fileName });
    }, 'The file could not be opened.');
  const remove = (file: BillFileInfo) =>
    act(file.id, async () => {
      await api(`/attachments/${file.id}`, { method: 'DELETE' });
      setRemoved(file);
      changed();
    }, 'The file was not removed.');
  const putBack = (file: BillFileInfo) =>
    act(file.id, async () => {
      await api(`/attachments/${file.id}/restore`, { method: 'POST' });
      setRemoved(null);
      changed();
    }, 'The file was not put back.');

  return (
    <Card title="Photos and PDFs">
      {saved.map((file) => (
        <View key={file.id} style={styles.file}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${file.fileName}`} android_ripple={{ color: palette.surface2 }} style={styles.open} onPress={() => void open(file)}>
            <SavedThumb file={file} />
            <FileName name={file.fileName} note={busy === file.id ? 'One moment…' : fileSize(file.sizeBytes)} />
          </Pressable>
          <IconBtn icon={X} label={`Remove ${file.fileName}`} onPress={() => void remove(file)} />
        </View>
      ))}
      <Uploads files={shown} />
      {removed && !onBill(removed.id) && (
        <View style={styles.undo}>
          <Text style={[ui.muted, ui.fill]} numberOfLines={1}>{removed.fileName} removed.</Text>
          <Btn label="Undo" onPress={() => void putBack(removed)} />
        </View>
      )}
      {error !== '' && <Notice look="problem">{error}</Notice>}
      {failed && (
        <Notice look="careful">
          <Text style={styles.waiting}>
            {countFiles(waiting)} waiting to be sent. {of.to === 'SALE' ? 'The bill itself is saved, and this' : 'This'} phone keeps the {waiting === 1 ? 'file' : 'files'} until the server has {waiting === 1 ? 'it' : 'them'}.
          </Text>
          <Text style={ui.rowSub}>{failed.error}</Text>
          <Btn label="Try again" onPress={sendAgain} />
        </Notice>
      )}
      <AddFiles owner={of} count={count} />
      {photo && <PhotoView {...photo} onClose={() => setPhoto(null)} />}
    </Card>
  );
}

const NOTES: Record<Upload['state'], string> = {
  PREPARING: 'Getting ready…', READY: 'Waiting to be sent', SENDING: 'Sending…', FAILED: 'Waiting to be sent', REFUSED: '', SENT: 'Added',
};

/** Files that are not on the server yet. */
function Uploads({ files }: { files: Upload[] }): ReactElement {
  return (
    <>
      {files.map((u) => (
        <View key={u.key} style={[styles.file, styles.coming]}>
          <View style={styles.open}>
            <Thumb uri={u.mimeType.startsWith('image/') && u.state !== 'PREPARING' && u.state !== 'REFUSED' ? uriOf(u) : ''} isPdf={!u.mimeType.startsWith('image/')} />
            <FileName
              name={u.name}
              note={u.state === 'REFUSED' ? `Not added. ${u.error}` : u.sizeBytes ? `${fileSize(u.sizeBytes)} · ${NOTES[u.state]}` : NOTES[u.state]}
              bad={u.state === 'REFUSED'}
            />
          </View>
          {u.state !== 'SENDING' && u.state !== 'SENT' && <IconBtn icon={X} label={`Remove ${u.name}`} onPress={() => dropUpload(u.key)} />}
        </View>
      ))}
    </>
  );
}

function AddFiles({ owner, count }: { owner: FileOwner; count: number }): ReactElement {
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const left = filesLeft(count);
  const add = async (from: FileSource) => {
    if (open) return;
    setOpen(true);
    setError('');
    try {
      await setChoosing(owner);
      const files = await pickFiles(from, left);
      if (files.length > 0) await addUploads(owner, files, count);
    } catch (e) {
      setError(errorText(e));
    } finally {
      await setChoosing(null);
      setOpen(false);
    }
  };
  if (left === 0) return <Text style={ui.muted}>10 files added, the most a bill can have.</Text>;
  return (
    <>
      <View style={styles.sources}>
        <Btn label="Take photo" icon={Camera} style={styles.source} onPress={() => void add('camera')} />
        <Btn label="Gallery" icon={Images} style={styles.source} onPress={() => void add('gallery')} />
        <Btn label="PDF" icon={FileText} style={styles.source} onPress={() => void add('pdf')} />
      </View>
      {error !== '' && <Notice look="problem">{error}</Notice>}
    </>
  );
}

const FileName = ({ name, note, bad }: { name: string; note: string; bad?: boolean }): ReactElement => (
  <View style={ui.fill}>
    <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">{name}</Text>
    <Text style={[ui.rowSub, bad && { color: palette.red }]}>{note}</Text>
  </View>
);

export const Thumb = ({ uri, isPdf, large }: { uri: string; isPdf: boolean; large?: boolean }): ReactElement => (
  <View style={[styles.thumb, large && styles.large]}>
    {isPdf ? <FileText size={24} color={palette.muted} /> : uri ? <Image source={{ uri }} resizeMethod="resize" style={styles.picture} /> : <ImageIcon size={24} color={palette.muted} />}
  </View>
);

/** Where a photo on the server can be shown from, once it has been fetched. A PDF is not fetched. */
function useSavedPhoto(file: BillFileInfo) {
  const { apiBaseUrl } = useShop();
  const [uri, setUri] = useState('');
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (file.kind === 'pdf') return;
    let current = true;
    setError('');
    savedFileUri(apiBaseUrl, file).then((at) => current && setUri(at), (e: unknown) => current && setError(errorText(e)));
    return () => {
      current = false;
    };
  }, [apiBaseUrl, file.id, file.kind, round]);
  return { uri, error, retry: useCallback(() => setRound((n) => n + 1), []) };
}

export function SavedThumb({ file, large = false }: { file: BillFileInfo; large?: boolean }): ReactElement {
  return <Thumb uri={useSavedPhoto(file).uri} isPdf={file.kind === 'pdf'} large={large} />;
}

/** The photos of a paper bill, one at a time, in a window that stays in view while it is typed in. */
export function PaperPhotos({ id, saved, height }: { id: string; saved: BillFileInfo[]; height: number }): ReactElement {
  const coming = useUploads(id).filter((u) => (isWaiting(u) || u.state === 'SENT') && u.state !== 'PREPARING' && !saved.some((f) => f.id === u.sent?.id));
  const pages = [...inPageOrder(saved).map((file) => ({ key: file.id, file })), ...coming.map((upload) => ({ key: upload.key, upload }))];
  const [chosen, setChosen] = useState('');
  const page = pages.find((p) => p.key === chosen) ?? pages[0];
  return (
    <View style={[styles.paper, { height }]}>
      {!page ? (
        <Text style={[ui.muted, styles.paperNote]}>No photo on this paper bill yet.</Text>
      ) : 'file' in page ? (
        <SavedPage key={page.key} file={page.file} />
      ) : page.upload.mimeType.startsWith('image/') ? (
        <Zoomable key={page.key} uri={uriOf(page.upload)} />
      ) : (
        <Text style={[ui.muted, styles.paperNote]}>{page.upload.name}</Text>
      )}
      {pages.length > 1 && (
        <View style={styles.pages}>
          {pages.map((p, i) => (
            <Pressable key={p.key} accessibilityRole="button" accessibilityLabel={`Page ${i + 1}`} accessibilityState={{ selected: p === page }} hitSlop={4} style={[styles.pageBtn, p === page && styles.pageOn]} onPress={() => setChosen(p.key)}>
              <Text style={[ui.rowTitle, p === page && { color: palette.limeInk }]}>{i + 1}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function SavedPage({ file }: { file: BillFileInfo }): ReactElement {
  const { apiBaseUrl } = useShop();
  const { uri, error, retry } = useSavedPhoto(file);
  const [problem, setProblem] = useState('');
  if (file.kind === 'pdf') {
    return (
      <View style={styles.paperNote}>
        <Btn label="Open the PDF" icon={FileText} onPress={() => void savedFileUri(apiBaseUrl, file).then(openPdf).catch((e: unknown) => setProblem(errorText(e)))} />
        {problem !== '' && <Text style={ui.rowSub}>{problem}</Text>}
      </View>
    );
  }
  if (uri) return <Zoomable uri={uri} />;
  if (!error) return <ActivityIndicator accessibilityLabel="Loading the photo" color={palette.lime} style={ui.loading} />;
  return (
    <View style={styles.paperNote}>
      <Text style={ui.muted}>The photo could not be shown. {error}</Text>
      <Btn label="Try again" onPress={retry} />
    </View>
  );
}

/** A photo as wide as the screen. A tap makes it large enough to read small writing. */
function Zoomable({ uri, onLarge }: { uri: string; onLarge?: (large: boolean) => void }): ReactElement {
  const { width } = useWindowDimensions();
  const [shape, setShape] = useState(0);
  const [large, setLarge] = useState(false);
  useEffect(() => Image.getSize(uri, (w, h) => setShape(h / w), () => setShape(1)), [uri]);
  const wide = large ? width * 2.5 : width;
  if (shape === 0) return <ActivityIndicator color={palette.lime} style={ui.loading} />;
  const turn = () => {
    setLarge(!large);
    onLarge?.(!large);
  };
  return (
    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="always">
      <ScrollView horizontal nestedScrollEnabled keyboardShouldPersistTaps="always">
        <Pressable accessibilityRole="imagebutton" accessibilityLabel={large ? 'Make the photo smaller' : 'Make the photo larger'} onPress={turn}>
          <Image source={{ uri }} resizeMethod="scale" style={{ width: wide, height: wide * shape }} />
        </Pressable>
      </ScrollView>
    </ScrollView>
  );
}

/** One photo over the whole screen. */
export function PhotoView({ uri, name, onClose }: { uri: string; name: string; onClose: () => void }): ReactElement {
  const [large, setLarge] = useState(false);
  return (
    <Modal visible={useContext(InViewContext)} statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.viewer}>
        {/* Opened over a section too, where the header would show the section and not the way back. */}
        <SectionContext.Provider value={null}><Header title={name} onBack={onClose} /></SectionContext.Provider>
        <View style={ui.fill}><Zoomable uri={uri} onLarge={setLarge} /></View>
        <Text style={styles.tip}>{large ? 'Tap the photo to see all of it' : 'Tap the photo to make it larger'}</Text>
      </SafeAreaView>
    </Modal>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    file: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.lineSoft, borderRadius: 12, overflow: 'hidden' },
    coming: { borderStyle: 'dashed', borderColor: palette.line },
    open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8 },
    thumb: { width: 56, height: 56, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface2 },
    large: { width: 104, height: 148 },
    picture: { width: '100%', height: '100%' },
    name: { color: palette.text, fontSize: 15, fontWeight: '500' },
    undo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    waiting: { color: palette.amber, fontSize: 15, lineHeight: 21, fontWeight: '500' },
    sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    source: { flexGrow: 1, paddingHorizontal: 10 },
    viewer: { flex: 1, backgroundColor: palette.bg, paddingTop: StatusBar.currentHeight ?? 0 },
    paper: { backgroundColor: palette.surface2, borderBottomWidth: 1, borderColor: palette.line },
    paperNote: { flex: 1, padding: 16, gap: 10, justifyContent: 'center' },
    pages: { position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
    pageBtn: { minWidth: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface },
    pageOn: { backgroundColor: palette.limeFill, borderColor: palette.limeFill },
    tip: { color: palette.muted, fontSize: 15, textAlign: 'center', padding: 12 },
  }),
);
