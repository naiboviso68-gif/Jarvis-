import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as FS from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { initLlama } from 'llama.rn';

const URL = 'https://huggingface.co/lmstudio-community/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf';
const PATH = FS.documentDirectory + 'model.gguf';
const SYSTEM = "Sen JARVIS'sin. Kısa ve net cevap ver. Aksi istenmedikçe Türkçe yaz.";
const TASKS = {
  Etsy: 'Write an Etsy listing in English: a title (max 140 characters), a description, and 13 tags (each max 20 characters). Do not invent product features. Product: ',
  eBay: 'Write an eBay listing in English: a title (max 80 characters), a description, and 10 search keywords. Do not invent product features. Product: ',
  YouTube: 'Şu konu için Türkçe YouTube senaryosu yaz: giriş cümlesi, 3 bölüm, kapanış. Konu: ',
};

export default function App() {
  const llama = useRef(null);
  const [status, setStatus] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [chat, setChat] = useState([]);
  const [voice, setVoice] = useState(true);
  const [listening, setListening] = useState(false);

  useSpeechRecognitionEvent('result', e => {
    const t = e.results?.[0]?.transcript || '';
    if (t) setText(t);
    if (e.isFinal && t.trim()) send(null, t);
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('error', e => {
    setListening(false);
    setStatus('Mikrofon hatası: ' + e.error);
  });

  async function listen() {
    if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setStatus('Mikrofon izni verilmedi'); return; }
    Speech.stop();
    setListening(true);
    setStatus('Dinliyorum… konuş');
    ExpoSpeechRecognitionModule.start({ lang: 'tr-TR', interimResults: true, continuous: false });
  }

  function speak(answer) {
    if (!voice || !answer.trim()) return;
    const clean = answer.replace(/[*#`_>]/g, '').slice(0, 900);
    Speech.stop();
    Speech.speak(clean, { language: 'tr-TR', rate: 1.0, pitch: 0.9 });
  }

  async function load() {
    setBusy(true);
    try {
      if (!(await FS.getInfoAsync(PATH)).exists) {
        const tmp = PATH + '.part';
        const job = FS.createDownloadResumable(URL, tmp, {}, p =>
          setStatus(`Model indiriliyor: ${Math.round(p.totalBytesWritten / 1e6)} MB`));
        const res = await job.downloadAsync();
        if (res?.status !== 200) throw new Error('İndirme hatası ' + res?.status);
        await FS.moveAsync({ from: tmp, to: PATH });
      }
      setStatus('Model açılıyor…');
      llama.current = await initLlama({ model: PATH, n_ctx: 4096 });
      setReady(true);
      setStatus('');
      if (voice) Speech.speak('Jarvis hazır.', { language: 'tr-TR' });
    } catch (e) { setStatus(e.message); }
    setBusy(false);
  }

  async function send(task, override) {
    const input = (override ?? text).trim();
    if (!input || busy || !ready) return;
    Speech.stop();
    setBusy(true);
    setText('');
    setStatus('Yazıyor…');
    const user = { role: 'user', content: task ? TASKS[task] + input : input };
    const shown = { ...user, label: task ? `${task}: ${input}` : input };
    const history = task ? [] : chat.slice(-4).map(({ role, content }) => ({ role, content }));
    let answer = '';
    const show = () => setChat([...chat, shown, { role: 'assistant', content: answer }]);
    show();
    try {
      await llama.current.completion(
        { messages: [{ role: 'system', content: SYSTEM }, ...history, user], jinja: true,
          enable_thinking: false, n_predict: 700, temperature: 0.7, penalty_repeat: 1.1 },
        d => { answer += d.token; show(); });
      setStatus('');
      if (!task) speak(answer);
    } catch (e) { setStatus(e.message); }
    setBusy(false);
  }

  const button = (title, onPress, off) => (
    <Pressable key={title} onPress={onPress} disabled={off} style={[s.btn, off && s.off]}>
      <Text style={s.btnText}>{title}</Text>
    </Pressable>
  );

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView style={s.fill} behavior="padding">
          <View style={s.row}>
            <Text style={s.title}>JARVIS</Text>
            {button(voice ? '🔊 Ses: Açık' : '🔇 Ses: Kapalı', () => {
              if (voice) Speech.stop();
              setVoice(!voice);
            })}
          </View>
          {!!status && <Text style={s.status}>{status}</Text>}
          {!ready ? (
            <View>{button('Modeli indir ve başlat', load, busy)}</View>
          ) : (
            <>
              <FlatList style={s.fill} data={chat} keyExtractor={(_, i) => String(i)}
                ListEmptyComponent={<Text style={s.status}>Yaz veya 🎤 Konuş butonuna basıp konuş.</Text>}
                renderItem={({ item }) => (
                  <Pressable onLongPress={() => Clipboard.setStringAsync(item.content)}
                    style={[s.msg, item.role === 'user' && s.mine]}>
                    <Text style={s.msgText}>{item.label || item.content}</Text>
                  </Pressable>
                )} />
              <View style={s.row}>{Object.keys(TASKS).map(t => button(t, () => send(t), busy))}</View>
              <View style={s.row}>
                <TextInput style={s.input} value={text} onChangeText={setText} multiline
                  placeholder="Mesaj, ürün veya konu" placeholderTextColor="#7f9a9c" />
                {button(listening ? '⏹ Dinliyor' : '🎤 Konuş', listen, busy)}
                {busy ? button('Durdur', () => llama.current.stopCompletion()) : button('Gönder', () => send())}
              </View>
            </>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0e2a30', paddingHorizontal: 12 },
  fill: { flex: 1 },
  title: { flex: 2, color: '#ffc857', fontSize: 28, fontWeight: '800', paddingVertical: 8 },
  status: { color: '#a9c4c6', paddingVertical: 6 },
  row: { flexDirection: 'row', gap: 8, paddingVertical: 4, alignItems: 'center' },
  btn: { flexGrow: 1, backgroundColor: '#ffc857', borderRadius: 10, padding: 12, alignItems: 'center' },
  off: { opacity: 0.4 },
  btnText: { color: '#0e2a30', fontWeight: '700' },
  msg: { backgroundColor: '#173c44', borderRadius: 12, padding: 12, marginVertical: 4 },
  mine: { backgroundColor: '#25606b', marginLeft: 40 },
  msgText: { color: '#eef6f6', fontSize: 16, lineHeight: 23 },
  input: { flex: 3, maxHeight: 110, color: '#eef6f6', backgroundColor: '#173c44', borderRadius: 10, padding: 12 },
});
