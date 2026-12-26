import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as FS from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import * as Contacts from 'expo-contacts';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { initLlama } from 'llama.rn';

const URL = 'https://huggingface.co/lmstudio-community/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf';
const PATH = FS.documentDirectory + 'model.gguf';
const SYSTEM = "Sen JARVIS'sin. Kısa ve net cevap ver, en fazla 3 cümle. Aksi istenmedikçe Türkçe yaz.";
const LANGS = { tr: 'tr-TR', ru: 'ru-RU', en: 'en-US' };
const LANGNAME = { tr: 'Turkish', ru: 'Russian', en: 'English' };
const TASKS = {
  Etsy: 'You are an Etsy SEO expert. Write in English: 1) Title max 140 characters with main keywords first, 2) Description with benefits and details, 3) Exactly 13 tags, each max 20 characters, 4) Materials list. Do not invent product features. Product: ',
  eBay: 'You are an eBay SEO expert. Write in English: 1) Title max 80 characters with keywords, 2) Description, 3) Item specifics list, 4) 10 search keywords. Do not invent product features. Product: ',
  YouTube: 'YouTube paketi hazırla, Türkçe: 1) 5 başlık seçeneği, 2) Senaryo: giriş, 3 bölüm, kapanış, 3) Video açıklaması, 4) 15 etiket, 5) Kapak resmi yazısı, en fazla 4 kelime. Konu: ',
};

export default function App() {
  const llama = useRef(null);
  const modeRef = useRef('tr');
  const friendRef = useRef(false);
  const [status, setStatus] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [chat, setChat] = useState([]);
  const [voice, setVoice] = useState(true);
  const [listening, setListening] = useState(false);
  const [mode, setMode] = useState('tr');

  useSpeechRecognitionEvent('result', e => {
    const t = e.results?.[0]?.transcript || '';
    if (t) setText(t);
    if (e.isFinal && t.trim()) send(null, t, friendRef.current);
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('error', e => {
    setListening(false);
    setStatus('Mikrofon hatası: ' + e.error);
  });

  async function listen(friend) {
    if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setStatus('Mikrofon izni verilmedi'); return; }
    friendRef.current = !!friend;
    Speech.stop();
    setListening(true);
    const lang = friend ? LANGS[modeRef.current] : 'tr-TR';
    setStatus(friend ? 'Arkadaşını dinliyorum…' : 'Dinliyorum… konuş');
    ExpoSpeechRecognitionModule.start({ lang, interimResults: true, continuous: false });
  }

  function speakPart(part, lang) {
    if (!voice) return;
    const clean = part.replace(/[*#`_>]/g, '').trim();
    if (clean) Speech.speak(clean, { language: lang || 'tr-TR', rate: 1.0, pitch: 0.95 });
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
  async function findNumber(name) {
    const perm = await Contacts.requestPermissionsAsync();
    if (!perm.granted) return null;
    const { data } = await Contacts.getContactsAsync({
      name, fields: [Contacts.Fields.PhoneNumbers],
    });
    return data[0]?.phoneNumbers?.[0]?.number?.replace(/[\s()-]/g, '') || null;
  }

  async function command(input) {
    const low = input.toLocaleLowerCase('tr-TR');
    const q = input.split(/[:：]/).slice(1).join(':').trim();
    const open = async (url, msg) => {
      try { await Linking.openURL(url); speakPart(msg); }
      catch { setStatus('Uygulama açılamadı'); }
      return true;
    };
    const now = new Date();
    if (low.includes('saat kaç')) {
      speakPart(`Saat ${now.getHours()} ${now.getMinutes()}`);
      return true;
    }
    const remind = low.match(/(\d+)\s*dakika sonra hatırlat[: ]*(.*)/);
    if (remind) {
      const mins = parseInt(remind[1]);
      speakPart(`${mins} dakika sonra hatırlatacağım`);
      setTimeout(() => speakPart('Hatırlatma: ' + (remind[2] || 'zamanı geldi')), mins * 60000);
      return true;
    }
    if (low.includes('aliexpress'))
      return open('https://www.aliexpress.com/wholesale?SearchText=' + encodeURIComponent(q) + '&SortType=total_tranpro_desc', 'AliExpress açılıyor, en çok satılanlar önde');
    if (low.includes('alibaba'))
      return open('https://www.alibaba.com/trade/search?SearchText=' + encodeURIComponent(q), 'Alibaba açılıyor');
    if (low.includes('etsy') && low.includes('ara'))
      return open('https://www.etsy.com/search?q=' + encodeURIComponent(q), ' Etsy açılıyor');
    if (low.includes('ebay') && low.includes('ara'))
      return open('https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(q), ' eBay açılıyor');
    if (low.includes('etsy') && low.includes('sat')) { send('Etsy', q); return true; }
    if (low.includes('ebay') && low.includes('sat')) { send('eBay', q); return true; }
    if (low.includes('messenger') && low.includes('gönder')) {
      if (q) await Clipboard.setStringAsync(q);
      return open('fb-messenger://', 'Messenger açılıyor, mesaj kopyalandı, yapıştır');
    }
    if (low.includes('messenger') && low.includes('aç'))
      return open('fb-messenger://', 'Messenger açılıyor');
    if (low.includes('instagram') && low.includes('ara'))
      return open('https://www.instagram.com/explore/search/keyword/?q=' + encodeURIComponent(q), 'Instagram açılıyor');
    if (low.includes('facebook') && low.includes('ara'))
      return open('https://www.facebook.com/search/people/?q=' + encodeURIComponent(q), 'Facebook açılıyor');
    if (low.includes('instagram') && low.includes('aç')) {
      try { await Linking.openURL('instagram://app'); } catch { await Linking.openURL('https://www.instagram.com'); }
      speakPart('Instagram açılıyor');
      return true;
    }
    if (low.includes('facebook') && low.includes('aç')) {
      try { await Linking.openURL('fb://feed'); } catch { await Linking.openURL('https://www.facebook.com'); }
      speakPart('Facebook açılıyor');
      return true;
    }
    if (low.includes('youtube') && low.includes('aç'))
      return open('https://www.youtube.com', 'YouTube açılıyor');
    if (low.includes('whatsapp') && low.includes('aç') && !low.includes('gönder'))
      return open('whatsapp://', 'WhatsApp açılıyor');

    const digits = input.replace(/\D/g, '');
    const nameMatch = input.match(/^(.+?)(?:'i|'ı|'u|'ü|'e|'a)?\s+(?:ara|telefon et|sms|whatsapp)/i);
    let number = digits.length >= 10 ? digits : null;
    if (!number && nameMatch) number = await findNumber(nameMatch[1].trim());

    if (/(^|\s)(ara|telefon et)/.test(low)) {
  async function send(task, override, friend) {
    const input = (override ?? text).trim();
    if (!input || busy || !ready) return;
    Speech.stop();
    setText('');
    const m = modeRef.current;
    if (!task && m === 'tr' && await command(input)) return;
    setBusy(true);
    setStatus('Yazıyor…');
    let system = SYSTEM, userText = task ? TASKS[task] + input : input;
    let speakLang = 'tr-TR';
    if (!task && m !== 'tr') {
      const from = friend ? LANGNAME[m] : 'Turkish';
      const to = friend ? 'Turkish' : LANGNAME[m];
      system = `You are a translator. Translate the user text from ${from} to ${to}. Output only the translation, nothing else.`;
      speakLang = friend ? 'tr-TR' : LANGS[m];
    }
    const user = { role: 'user', content: userText };
    const shown = { ...user, label: task ? `${task}: ${input}` : input };
    const history = (task || m !== 'tr') ? [] : chat.slice(-4).map(({ role, content }) => ({ role, content }));
    let answer = '';
    const spoken = /[.!?…]+\s/g;
    const show = () => setChat([...chat, shown, { role: 'assistant', content: answer }]);
    show();
    try {
      await llama.current.completion(
        { messages: [{ role: 'system', content: system }, ...history, user], jinja: true,
          enable_thinking: false, n_predict: task ? 700 : 300, temperature: 0.3, penalty_repeat: 1.1 },
        d => {
          answer += d.token; show();
          const mm = spoken.exec(answer);
          if (mm) { speakPart(answer.slice(spoken.lastIndex, mm.index + mm[0].length), speakLang); spoken.lastIndex = mm.index + mm[0].length; }
        });
      setStatus('');
      speakPart(answer.slice(spoken.lastIndex), speakLang);
    } catch (e) { setStatus(e.message); }
    setBusy(false);
  }
  const button = (title, onPress, off) => (
    <Pressable key={title} onPress={onPress} disabled={off} style={[s.btn, off && s.off]}>
      <Text style={s.btnText}>{title}</Text>
    </Pressable>
  );

  const setLang = m => { modeRef.current = m; setMode(m); };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView style={s.fill} behavior="padding">
          <View style={s.row}>
            <Text style={s.title}>KIHA</Text>
            {button(voice ? '🔊 Ses: Açık' : '🔇 Ses: Kapalı', () => {
              if (voice) Speech.stop();
              setVoice(!voice);
            })}
          </View>
          <View style={s.row}>
            {button(mode === 'tr' ? '✅ Türkçe' : 'Türkçe', () => setLang('tr'))}
            {button(mode === 'ru' ? '✅ Rusça' : 'Rusça', () => setLang('ru'))}
            {button(mode === 'en' ? '✅ English' : 'English', () => setLang('en'))}
          </View>
          {!!status && <Text style={s.status}>{status}</Text>}
          {!ready ? (
            <View>{button('Modeli indir ve başlat', load, busy)}</View>
          ) : (
            <>
              <FlatList style={s.fill} data={chat} keyExtractor={(_, i) => String(i)}
                ListEmptyComponent={<Text style={s.status}>{mode === 'tr' ? 'Yaz veya 🎤 Ben butonuna basıp konuş. Örnek: Ahmet\'i ara, 【entity-AliExpress¦canonical_name=AliExpress】\'te ara: cüzdan' : '🎤 Ben: sen Türkçe konuş, KIHA çevirsin. 🎤 Arkadaş: arkadaşın konuşsun, KIHA Türkçe söylesin.'}</Text>}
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
                {button(listening ? '⏹ Dinliyor' : '🎤 Ben', () => listen(false), busy)}
                {mode !== 'tr' && button('🎤 Arkadaş', () => listen(true), busy)}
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
