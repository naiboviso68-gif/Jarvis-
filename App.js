import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as FS from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import * as Contacts from 'expo-contacts/legacy';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { initLlama } from 'llama.rn';

const URL = 'https://huggingface.co/lmstudio-community/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf';
const PATH = FS.documentDirectory + 'model.gguf';
const SYSTEM = 'Sen KIHA adlı asistansın. Kısa ve net cevap ver, en fazla 3 cümle. Aksi istenmedikçe Türkçe yaz.';
const LANGS = { tr: 'tr-TR', ru: 'ru-RU', en: 'en-US' };
const NAMES = { tr: 'Turkish', ru: 'Russian', en: 'English' };
const TASKS = {
  Etsy: 'You are an Etsy SEO expert. Write in English: a title (max 140 characters), a description, exactly 13 tags (each max 20 characters) and a materials list. Do not invent features. Product: ',
  eBay: 'You are an eBay SEO expert. Write in English: a title (max 80 characters), a description, item specifics and 10 keywords. Do not invent features. Product: ',
  YouTube: 'Türkçe YouTube paketi hazırla: 5 başlık, senaryo (giriş, 3 bölüm, kapanış), açıklama, 15 etiket, en fazla 4 kelimelik kapak yazısı. Konu: ',
};
const SEARCH = {
  aliexpress: 'https://www.aliexpress.com/wholesale?SortType=total_tranpro_desc&SearchText=',
  alibaba: 'https://www.alibaba.com/trade/search?SearchText=',
  etsy: 'https://www.etsy.com/search?q=',
  ebay: 'https://www.ebay.com/sch/i.html?_nkw=',
  instagram: 'https://www.instagram.com/explore/search/keyword/?q=',
  facebook: 'https://www.facebook.com/search/people/?q=',
  youtube: 'https://www.youtube.com/results?search_query=',
};
const APPS = {
  messenger: 'fb-messenger://',
  instagram: 'https://www.instagram.com',
  facebook: 'https://www.facebook.com',
  youtube: 'https://www.youtube.com',
  whatsapp: 'whatsapp://send',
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
  const [mode, setMode] = useState('tr');
  const friendRef = useRef(false);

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
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      setStatus('Mikrofon izni verilmedi');
      return;
    }
    friendRef.current = friend;
    Speech.stop();
    setListening(true);
    setStatus('Dinliyorum…');
    ExpoSpeechRecognitionModule.start({ lang: friend ? LANGS[mode] : 'tr-TR', interimResults: true, continuous: false });
  }

  function speak(part, lang = 'tr-TR') {
    const clean = part.replace(/[*#`_>]/g, '').trim();
    if (voice && clean) Speech.speak(clean, { language: lang });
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
      speak('Hazırım.');
    } catch (e) {
      setStatus(e.message);
    }
    setBusy(false);
  }

  async function findNumber(name) {
    const perm = await Contacts.requestPermissionsAsync();
    if (!perm.granted) return null;
    const { data } = await Contacts.getContactsAsync({ name, fields: [Contacts.Fields.PhoneNumbers] });
    const person = data.find(c => c.phoneNumbers?.length);
    return person ? person.phoneNumbers[0].number.replace(/[^\d+]/g, '') : null;
  }

  async function open(url, message) {
    try {
      await Linking.openURL(url);
      speak(message);
    } catch {
      setStatus('Uygulama açılamadı');
    }
  }

  async function command(input) {
    const low = input.toLocaleLowerCase('tr-TR');
    const head = input.split(':')[0];
    const headLow = head.toLocaleLowerCase('tr-TR');
    const q = input.split(':').slice(1).join(':').trim();
    const now = new Date();

    if (low.includes('saat kaç')) {
      const time = `Saat ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
      setStatus(time);
      speak(time);
      return true;
    }
    const remind = low.match(/(\d+)\s*dakika sonra hatırlat\S*(.*)/);
    if (remind) {
      setTimeout(() => speak('Hatırlatma: ' + (remind[2].replace(':', '') || 'zamanı geldi')), Number(remind[1]) * 60000);
      setStatus(`${remind[1]} dakika sonra hatırlatacağım (uygulama açık kalmalı)`);
      return true;
    }
    const site = Object.keys(SEARCH).find(k => headLow.includes(k));
    if (site && q && /(^|\s)ara(\s|$)/.test(headLow)) {
      await open(SEARCH[site] + encodeURIComponent(q), 'Arıyorum');
      return true;
    }
    if ((site === 'etsy' || site === 'ebay') && q && headLow.includes('sat')) {
      await send(site === 'etsy' ? 'Etsy' : 'eBay', q);
      return true;
    }
    const app = Object.keys(APPS).find(k => headLow.includes(k));
    if (app && /(^|\s)aç(\s|$)/.test(headLow)) {
      await open(APPS[app], 'Açıyorum');
      return true;
    }
    if (app === 'messenger' && q) {
      await Clipboard.setStringAsync(q);
      await open(APPS.messenger, 'Mesaj kopyalandı');
      return true;
    }

    const match = head.trim().match(/^(.+?)(?:['’](?:y?[iıuüea]))?\s+(ara|telefon et|sms|whatsapp)(?:\s|$)/i);
    if (!match) return false;
    const digits = match[1].replace(/[^\d+]/g, '');
    const number = digits.length >= 10 ? digits : await findNumber(match[1].trim());
    if (!number) {
      setStatus('Rehberde bulunamadı: ' + match[1]);
      return true;
    }
    const kind = match[2].toLocaleLowerCase('tr-TR');
    if (kind === 'sms') await open(`sms:${number}?body=${encodeURIComponent(q)}`, 'SMS hazır');
    else if (kind === 'whatsapp') await open(`https://wa.me/${number.replace('+', '')}?text=${encodeURIComponent(q)}`, 'WhatsApp açılıyor');
    else await open('tel:' + number, 'Arama ekranı açılıyor');
    return true;
  }

  async function send(task, override, friend) {
    const input = (override ?? text).trim();
    if (!input || busy) return;
    Speech.stop();
    setText('');
    setStatus('');
    try {
      if (!task && mode === 'tr' && await command(input)) return;
    } catch (e) {
      setStatus(e.message);
      return;
    }
    setBusy(true);
    setStatus('Yazıyor…');
    let system = SYSTEM;
    let lang = 'tr-TR';
    if (!task && mode !== 'tr') {
      const from = NAMES[friend ? mode : 'tr'];
      const to = NAMES[friend ? 'tr' : mode];
      system = `You are a translator. Translate from ${from} to ${to}. Output only the translation.`;
      lang = LANGS[friend ? 'tr' : mode];
    }
    const user = { role: 'user', content: task ? TASKS[task] + input : input };
    const shown = { ...user, label: task ? `${task}: ${input}` : input };
    const history = task || mode !== 'tr' ? [] : chat.slice(-4).map(({ role, content }) => ({ role, content }));
    let answer = '';
    let said = 0;
    const show = () => setChat([...chat, shown, { role: 'assistant', content: answer }]);
    show();
    try {
      await llama.current.completion(
        { messages: [{ role: 'system', content: system }, ...history, user], jinja: true,
          enable_thinking: false, n_predict: task ? 700 : 300, temperature: 0.3, penalty_repeat: 1.1 },
        d => {
          answer += d.token;
          show();
          const end = answer.slice(said).search(/[.!?…]\s/);
          if (end >= 0) {
            speak(answer.slice(said, said + end + 1), lang);
            said += end + 2;
          }
        });
      speak(answer.slice(said), lang);
      setStatus('');
    } catch (e) {
      setStatus(e.message);
    }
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
            <Text style={s.title}>KIHA</Text>
            {button(voice ? '🔊 Ses açık' : '🔇 Ses kapalı', () => { Speech.stop(); setVoice(!voice); })}
          </View>
          <View style={s.row}>
            {[['tr', 'Türkçe'], ['ru', 'Rusça'], ['en', 'İngilizce']].map(([code, name]) =>
              button(mode === code ? '✅ ' + name : name, () => setMode(code)))}
          </View>
          {!!status && <Text style={s.status}>{status}</Text>}
          {!ready ? (
            <View>{button('Modeli indir ve başlat', load, busy)}</View>
          ) : (
            <>
              <FlatList style={s.fill} data={chat} keyExtractor={(_, i) => String(i)}
                ListEmptyComponent={<Text style={s.status}>Örnek: Ahmet'i ara · Ahmet'e sms: merhaba · AliExpress'te ara: lamba</Text>}
                renderItem={({ item }) => (
                  <Pressable onLongPress={() => Clipboard.setStringAsync(item.content)}
                    style={[s.msg, item.role === 'user' && s.mine]}>
                    <Text style={s.msgText}>{item.label || item.content}</Text>
                  </Pressable>
                )} />
              <View style={s.row}>{Object.keys(TASKS).map(t => button(t, () => send(t), busy))}</View>
              <View style={s.row}>
                {button(listening ? '⏹ Dur' : '🎤 Ben', () => listen(false), busy)}
                {mode !== 'tr' && button('🎤 Arkadaş', () => listen(true), busy)}
                {busy ? button('Durdur', () => llama.current.stopCompletion()) : button('Gönder', () => send())}
              </View>
              <TextInput style={s.input} value={text} onChangeText={setText} multiline
                placeholder="Mesaj, ürün veya konu" placeholderTextColor="#7f9a9c" />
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
  input: { maxHeight: 110, color: '#eef6f6', backgroundColor: '#173c44', borderRadius: 10, padding: 12, marginBottom: 6 },
});
