import { countFiles, fileSize, filesLeft, type BillFileInfo } from '@vyavora/contracts';
import { Camera, FileText, Image as ImageIcon, Images, X } from 'lucide-react-native';
import { useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { palette, themed } from '../theme';
import { openPdf, pickFiles, savedFileUri, type FileSource } from './pick-files';
import { Btn, Card, Header, IconBtn, Notice, styles as ui } from './ui';
import { addUploads, dropUpload, isWaiting, sendAgain, setChoosing, uriOf, useUploads, type FileOwner, type Upload } from './uploads';
import { errorText, useShop } from './use-shop';

/** Files chosen for a bill that is not saved yet. They are sent once it is. */
export function DraftFiles({ draftKey }: { draftKey: string }): ReactElement {
  const files = useUploads(draftKey);
  const count = files.filter((u) => u.state !== 'REFUSED').length;
  return (
    <Card title="Photos and PDFs">
      <Uploads files={files} />
      <AddFiles owner={{ owner: draftKey, onBill: false }} count={count} />
      {count > 0 && <Text style={ui.rowSub}>These are added when you save the bill.</Text>}
    </Card>
  );
}

/** The files of a saved bill: add, open, remove. */
export function BillFiles({ saleId, saved }: { saleId: string; saved: BillFileInfo[] }): ReactElement {
  const { api, apiBaseUrl, changed } = useShop();
  const uploads = useUploads(saleId);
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
            {countFiles(waiting)} waiting to be sent. The bill itself is saved, and this phone keeps the {waiting === 1 ? 'file' : 'files'} until the server has {waiting === 1 ? 'it' : 'them'}.
          </Text>
          <Text style={ui.rowSub}>{failed.error}</Text>
          <Btn label="Try again" onPress={sendAgain} />
        </Notice>
      )}
      <AddFiles owner={{ owner: saleId, onBill: true }} count={count} />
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

const Thumb = ({ uri, isPdf }: { uri: string; isPdf: boolean }): ReactElement => (
  <View style={styles.thumb}>
    {isPdf ? <FileText size={24} color={palette.muted} /> : uri ? <Image source={{ uri }} resizeMethod="resize" style={styles.picture} /> : <ImageIcon size={24} color={palette.muted} />}
  </View>
);

function SavedThumb({ file }: { file: BillFileInfo }): ReactElement {
  const { apiBaseUrl } = useShop();
  const [uri, setUri] = useState('');
  useEffect(() => {
    if (file.kind === 'pdf') return;
    let current = true;
    savedFileUri(apiBaseUrl, file).then((at) => current && setUri(at), () => {});
    return () => {
      current = false;
    };
  }, [apiBaseUrl, file.id, file.kind]);
  return <Thumb uri={uri} isPdf={file.kind === 'pdf'} />;
}

/** One photo over the whole screen. A tap makes it large enough to read small writing. */
function PhotoView({ uri, name, onClose }: { uri: string; name: string; onClose: () => void }): ReactElement {
  const { width } = useWindowDimensions();
  const [shape, setShape] = useState(0);
  const [large, setLarge] = useState(false);
  useEffect(() => Image.getSize(uri, (w, h) => setShape(h / w), () => setShape(1)), [uri]);
  const wide = large ? width * 2.5 : width;
  return (
    <Modal visible statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.viewer}>
        <Header title={name} onBack={onClose} />
        {shape === 0 ? (
          <ActivityIndicator color={palette.lime} style={ui.loading} />
        ) : (
          <ScrollView>
            <ScrollView horizontal>
              <Pressable accessibilityRole="imagebutton" accessibilityLabel={large ? 'Make the photo smaller' : 'Make the photo larger'} onPress={() => setLarge(!large)}>
                <Image source={{ uri }} resizeMethod="scale" style={{ width: wide, height: wide * shape }} />
              </Pressable>
            </ScrollView>
          </ScrollView>
        )}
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
    picture: { width: 56, height: 56 },
    name: { color: palette.text, fontSize: 15, fontWeight: '500' },
    undo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    waiting: { color: palette.amber, fontSize: 15, lineHeight: 21, fontWeight: '500' },
    sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    source: { flexGrow: 1, paddingHorizontal: 10 },
    viewer: { flex: 1, backgroundColor: palette.bg, paddingTop: StatusBar.currentHeight ?? 0 },
    tip: { color: palette.muted, fontSize: 15, textAlign: 'center', padding: 12 },
  }),
);
