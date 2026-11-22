import { useEffect, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api, fileUrl } from '../api';
import { colors, money, todayIso } from '../theme';
import { useAccess } from '../access';
import { Banner, Button, Card, Field, Heading, PickerField, RemoveLink, Row, Screen, Table, useLayout } from '../ui';

const empty = () => ({
  docNo: '',
  nic: '',
  name: '',
  address: '',
  mobileNo: '',
  location: '',
  agentName: '',
  agentCommission: '0',
  riderName: '',
  riderCommission: '0',
  jobType: 'XR',
  jobNoteNo: '',
  date: todayIso(),
  note: '',
  buddy: '',
  answered: '',
  totalAmount: '',
});

const emptyItem = () => ({ category: '', itemName: '', condition: '', weight: '', rate: '', description: '' });

export function ClientScreen({ onBack, docNo, readOnly }) {
  const [form, setForm] = useState(empty());
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState(emptyItem());
  const [images, setImages] = useState([]);
  const [imageType, setImageType] = useState('ID Front');
  const [pending, setPending] = useState([]);
  const [lookups, setLookups] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState('');
  const [storageReady, setStorageReady] = useState(true);
  const screenRef = useRef(null);
  const jobRef = useRef('');
  const { can, role, title, username } = useAccess();
  const canChange = form.docNo ? (can('clients', 'update') || can('cashier', 'update')) : can('clients', 'create');
  const canAddPhoto = Boolean(form.docNo) && (canChange || (role === 'Rider' && can('clients', 'view')));
  const canRemove = can('clients', 'delete') || can('cashier', 'delete');
  const { phone } = useLayout();

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function loadPending() {
    setPending(await api('/api/clients?status=0'));
  }

  async function openJob(id, options = {}) {
    const job = await api(`/api/clients/${id}`);
    setForm({
      docNo: job.doc_no,
      nic: job.nic || '',
      name: job.name || '',
      address: job.address || '',
      mobileNo: job.mobile_no || '',
      location: job.location || '',
      agentName: job.agent_name || '',
      agentCommission: String(job.agent_commission ?? 0),
      riderName: job.rider_name || '',
      riderCommission: String(job.rider_commission ?? 0),
      jobType: job.job_type || '',
      jobNoteNo: job.job_note_no || '',
      date: job.date || todayIso(),
      note: job.note || '',
      buddy: job.buddy || '',
      answered: job.answered || '',
      totalAmount: String(job.total_amount ?? ''),
    });
    setItems(job.items.map((item) => ({
      category: item.category,
      itemName: item.item_name,
      condition: item.condition,
      weight: String(item.weight),
      rate: item.rate || '',
      description: item.description || '',
    })));
    setImages(job.images || []);
    jobRef.current = job.doc_no || '';
    if (!options.keepPlace) screenRef.current?.scrollTo({ y: 0, animated: true });
  }

  useEffect(() => {
    api('/api/lookups').then(setLookups).catch((e) => setError(e.message));
    api('/api/firebase/status').then((row) => setStorageReady(Boolean(row.configured))).catch(() => setStorageReady(false));
    loadPending().catch((e) => setError(e.message));
    if (docNo) openJob(docNo).catch((e) => setError(e.message));
  }, [docNo]);

  const opts = (type) => (lookups[type] || []).map((row) => ({ value: row.description, label: row.description }));
  const ownRiderName = () => {
    const riders = lookups.rider || [];
    const match = (value) => riders.find((row) => String(row.description || '').trim().toLowerCase() === String(value || '').trim().toLowerCase());
    if (title && match(title)) return match(title).description;
    if (username && match(username)) return match(username).description;
    return String(title || username || '').trim();
  };
  const riderOptions = role === 'Rider'
    ? (ownRiderName() ? [{ value: ownRiderName(), label: ownRiderName() }] : [])
    : opts('rider');

  useEffect(() => {
    if (role !== 'Rider') return;
    const name = ownRiderName();
    if (!name) return;
    setForm((current) => (current.docNo || current.riderName ? current : { ...current, riderName: name }));
  }, [role, title, username, lookups]);
  const itemsForCategory = (lookups.item || [])
    .filter((row) => !draft.category || row.category === draft.category)
    .map((row) => ({ value: row.description, label: row.description }));

  async function persistJob(nextItems) {
    if (!form.name || !form.mobileNo) {
      throw new Error('Customer name and mobile number are required');
    }
    const body = { ...form, mobileNo: form.mobileNo, items: nextItems };
    const current = form.docNo || jobRef.current;
    if (!current) {
      const created = await api('/api/clients', { method: 'POST', body });
      jobRef.current = created.docNo;
      set('docNo', created.docNo);
      return created.docNo;
    }
    await api(`/api/clients/${current}`, { method: 'PUT', body });
    return current;
  }

  async function save() {
    setError('');
    setMessage('');
    try {
      const docNo = await persistJob(items);
      setMessage(form.docNo ? `Job ${docNo} updated` : `Job ${docNo} saved`);
      await loadPending();
    } catch (e) {
      setError(e.message);
    }
  }

  async function addItem() {
    if (!draft.itemName || !draft.weight) {
      setError('Choose an item and enter the weight');
      return;
    }
    const next = [...items, { ...draft }];
    setError('');
    setMessage('');
    try {
      await persistJob(next);
      setItems(next);
      setDraft(emptyItem());
      setMessage('Item saved. Add the next item.');
      await loadPending();
    } catch (e) {
      setError(e.message);
    }
  }

  async function removeItem(index) {
    const next = items.filter((_, itemIndex) => itemIndex !== index);
    setError('');
    try {
      if (form.docNo || jobRef.current) await persistJob(next);
      setItems(next);
      if (form.docNo || jobRef.current) {
        setMessage('Item removed');
        await loadPending();
      }
    } catch (e) {
      setError(e.message);
    }
  }

  async function reject() {
    if (!form.docNo) return;
    try {
      await api(`/api/clients/${form.docNo}/reject`, { method: 'POST', body: {} });
      setMessage('Job rejected');
      jobRef.current = '';
      setForm(empty());
      setItems([]);
      setImages([]);
      await loadPending();
    } catch (e) {
      setError(e.message);
    }
  }

  function noteError(text, keepPlace) {
    setMessage('');
    setError(text);
    if (!keepPlace) screenRef.current?.scrollTo?.({ y: 0, animated: true });
  }

  function chooseWebFiles(capture) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      if (capture) input.setAttribute('capture', 'environment');
      else input.multiple = true;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      input.style.width = '1px';
      input.style.height = '1px';
      document.body.appendChild(input);
      const finish = (files) => {
        input.remove();
        resolve(files);
      };
      input.addEventListener('change', () => finish(input.files ? Array.from(input.files) : []));
      input.addEventListener('cancel', () => finish([]));
      input.click();
    });
  }

  function toJpegFile(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const image = document.createElement('img');
      image.onload = () => {
        const maxEdge = 1280;
        const width = image.naturalWidth || image.width || 1;
        const height = image.naturalHeight || image.height || 1;
        const scale = Math.min(1, maxEdge / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(file);
          return;
        }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (!blob) {
            resolve(null);
            return;
          }
          const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          resolve(new File([blob], `photo-${stamp}.jpg`, { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.72);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      image.src = url;
    });
  }

  async function addPhoto(source) {
    if (!form.docNo) {
      noteError('Save the job before adding photos');
      return;
    }
    try {
      const uploadAsset = async (asset, index) => {
        const data = new FormData();
        data.append('type', imageType);
        data.append('image', {
          uri: asset.uri,
          name: asset.fileName || `photo-${Date.now()}-${index}.jpg`,
          type: asset.mimeType || 'image/jpeg',
        });
        await api(`/api/clients/${form.docNo}/images`, { method: 'POST', body: data });
      };
      if (Platform.OS === 'web') {
        const picked = await chooseWebFiles(source === 'camera');
        if (!picked.length) return;
        setUploading('photo');
        setError('');
        let saved = 0;
        const failed = [];
        for (let index = 0; index < picked.length; index += 1) {
          setMessage(picked.length > 1 ? `Uploading ${index + 1} of ${picked.length}…` : 'Uploading photo…');
          try {
            const file = await toJpegFile(picked[index]);
            if (!file) {
              failed.push(picked[index].name || `photo ${index + 1}`);
              continue;
            }
            const imageBase64 = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(new Error('Could not read the photo'));
              reader.readAsDataURL(file);
            });
            await api(`/api/clients/${form.docNo}/images`, {
              method: 'POST',
              body: { type: imageType, name: file.name, contentType: 'image/jpeg', imageBase64 },
            });
            saved += 1;
          } catch (err) {
            failed.push(picked[index].name || err.message);
          }
        }
        await openJob(form.docNo, { keepPlace: true });
        if (!saved) {
          noteError(failed.length ? `Could not save the photos. ${failed[0]}` : 'This photo could not be prepared. Try Photo library.', true);
          return;
        }
        setMessage(saved === 1 ? 'Photo saved in Firebase' : `${saved} photos saved in Firebase`);
        if (failed.length) noteError(`Saved ${saved}. Could not save ${failed.length}.`, true);
        return;
      }
      let assets = [];
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          noteError('Allow camera access to take a photo');
          return;
        }
        const picked = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
        if (picked.canceled) return;
        assets = picked.assets || [];
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          noteError('Allow photo library access to choose a picture');
          return;
        }
        const picked = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.7,
          allowsMultipleSelection: true,
        });
        if (picked.canceled) return;
        assets = picked.assets || [];
      }
      if (!assets.length) return;
      setUploading('photo');
      setError('');
      for (let index = 0; index < assets.length; index += 1) {
        setMessage(assets.length > 1 ? `Uploading ${index + 1} of ${assets.length}…` : 'Uploading photo…');
        await uploadAsset(assets[index], index);
      }
      await openJob(form.docNo, { keepPlace: true });
      setMessage(assets.length === 1 ? 'Photo saved in Firebase' : `${assets.length} photos saved in Firebase`);
    } catch (e) {
      noteError(e.message, true);
    } finally {
      setUploading('');
    }
  }

  async function removeJob() {
    if (!form.docNo) return;
    try {
      await api(`/api/clients/${form.docNo}`, { method: 'DELETE' });
      jobRef.current = '';
      setForm(empty());
      setItems([]);
      setImages([]);
      setMessage('Job removed. It stays in the database but is hidden from the desk and reports.');
      await loadPending();
    } catch (e) {
      noteError(e.message);
    }
  }

  async function removePhoto(image) {
    try {
      await api(`/api/clients/${form.docNo}/images/${image.id}`, { method: 'DELETE' });
      await openJob(form.docNo, { keepPlace: true });
      setMessage('Photo deleted from Firebase');
    } catch (e) {
      noteError(e.message);
    }
  }

  return (
    <Screen ref={screenRef} title="Client Details" subtitle="Open a buying job, record the gold, and keep the pending list close at hand." onBack={onBack}>
      <Banner text={error} />
      <Banner text={message} kind="ok" />
      <Card>
        <Heading aside={<View style={styles.badge}><Text style={styles.badgeText}>{form.jobType || 'Draft'}</Text></View>}>
          {form.docNo ? `Job ${form.docNo}` : 'New job'}
        </Heading>
        <Row>
          <Field label="NIC" value={form.nic} onChangeText={(v) => set('nic', v)} />
          <Field label="Customer name" value={form.name} onChangeText={(v) => set('name', v)} />
          <Field label="Mobile" value={form.mobileNo} onChangeText={(v) => set('mobileNo', v)} keyboardType="phone-pad" />
        </Row>
        <Field label="Address" value={form.address} onChangeText={(v) => set('address', v)} />
        <Row>
          <Field label="Location" value={form.location} onChangeText={(v) => set('location', v)} />
          <PickerField label="Job type" value={form.jobType} options={opts('jobType')} onChange={(v) => set('jobType', v)} />
          <Field label="Job note" value={form.jobNoteNo} onChangeText={(v) => set('jobNoteNo', v)} />
          <Field label="Date" value={form.date} onChangeText={(v) => set('date', v)} placeholder="YYYY-MM-DD" />
        </Row>
        <Row>
          <PickerField label="Agent" value={form.agentName} options={opts('agent')} onChange={(v) => set('agentName', v)} />
          <Field label="Agent commission" value={form.agentCommission} onChangeText={(v) => set('agentCommission', v)} keyboardType="decimal-pad" />
          <PickerField label="Rider" value={form.riderName} options={riderOptions} onChange={(v) => set('riderName', v)} />
          <Field label="Rider commission" value={form.riderCommission} onChangeText={(v) => set('riderCommission', v)} keyboardType="decimal-pad" />
        </Row>
        <Row>
          <PickerField label="Buddy" value={form.buddy} options={opts('rider')} onChange={(v) => set('buddy', v)} />
          <Field label="Answered" value={form.answered} onChangeText={(v) => set('answered', v)} />
          <Field label="Total amount" value={form.totalAmount} onChangeText={(v) => set('totalAmount', v)} keyboardType="decimal-pad" />
        </Row>
        <Field label="Note" value={form.note} onChangeText={(v) => set('note', v)} multiline />
        {readOnly || !canChange ? null : (
          <Row>
            <Button title={form.docNo ? 'Update job' : 'Save job'} onPress={save} />
            <Button title="Clear" kind="ghost" onPress={() => { jobRef.current = ''; setForm(empty()); setItems([]); setImages([]); }} />
            {can('clients', 'update') ? <Button title="Reject" kind="danger" onPress={reject} /> : null}
            {form.docNo && canRemove ? <Button title="Remove job" kind="danger" onPress={removeJob} /> : null}
          </Row>
        )}
      </Card>

      <Card>
        <Heading>Items</Heading>
        <Row>
          <PickerField label="Category" value={draft.category} options={opts('category')} onChange={(category) => setDraft({ ...draft, category, itemName: '' })} />
          <PickerField label="Item" value={draft.itemName} options={itemsForCategory} onChange={(itemName) => setDraft({ ...draft, itemName })} />
          <PickerField label="Condition" value={draft.condition} options={opts('condition')} onChange={(condition) => setDraft({ ...draft, condition })} />
        </Row>
        <Row>
          <Field label="Weight (g)" value={draft.weight} onChangeText={(weight) => setDraft({ ...draft, weight })} keyboardType="decimal-pad" />
          <Field label="Rate" value={draft.rate} onChangeText={(rate) => setDraft({ ...draft, rate })} />
          <Field label="Description" value={draft.description} onChangeText={(description) => setDraft({ ...draft, description })} />
        </Row>
        {readOnly ? null : <Button title="Add item" kind="ghost" onPress={addItem} />}
        <Table
          columns={[
            { key: 'category', label: 'Category' },
            { key: 'itemName', label: 'Item' },
            { key: 'condition', label: 'Condition' },
            { key: 'weight', label: 'Weight' },
            { key: 'rate', label: 'Rate' },
            ...(readOnly || !canChange ? [] : [{
              key: 'remove',
              label: '',
              render: (row) => <RemoveLink onPress={() => removeItem(row.id)} />,
            }]),
          ]}
          rows={items.map((item, index) => ({ ...item, id: index }))}
          empty="No items yet."
        />
      </Card>

      <Card>
        <Heading>Photos</Heading>
        {!storageReady ? <Text style={styles.photoEmpty}>Firebase is not connected yet. A super admin must open Firebase and save the storage account before photos can be kept.</Text> : null}
        <Row>
          <PickerField
            label="Image type"
            value={imageType}
            options={(lookups.imageType || []).map((row) => ({
              value: row.description,
              label: row.description,
              group: row.category || '',
            }))}
            onChange={setImageType}
          />
          {readOnly || !canAddPhoto ? null : <Button title={uploading === 'photo' ? 'Uploading…' : 'Camera'} onPress={() => addPhoto('camera')} disabled={Boolean(uploading)} />}
          {readOnly || !canAddPhoto ? null : <Button title="Select photos" kind="ghost" onPress={() => addPhoto('library')} disabled={Boolean(uploading)} />}
        </Row>
        <View style={styles.photos}>
          {images.map((image) => (
            <View key={image.id} style={[styles.photoWrap, phone && styles.photoWrapPhone]}>
              <StoredImage image={image} onRemove={canRemove ? () => removePhoto(image) : null} />
            </View>
          ))}
          {!images.length ? <Text style={styles.photoEmpty}>No photos attached.</Text> : null}
        </View>
      </Card>

      <Card>
        <Heading>{role === 'Rider' ? 'Your pending jobs' : 'Pending jobs'}</Heading>
        {groupByDate(pending).map((group) => (
          <View key={group.date} style={{ marginTop: 8 }}>
            <Text style={{ color: colors.gold, fontWeight: '800', marginBottom: 6 }}>{group.date}</Text>
            <PendingTable rows={group.rows} />
          </View>
        ))}
        {!pending.length ? <Text style={styles.photoEmpty}>No pending jobs.</Text> : null}
      </Card>
    </Screen>
  );

  function PendingTable({ rows }) {
    return (
      <Table
        columns={[
          { key: 'name', label: 'Customer' },
          { key: 'doc_no', label: 'Job' },
          { key: 'mobile_no', label: 'Mobile' },
          { key: 'agent_name', label: 'Agent' },
          { key: 'rider_name', label: 'Rider' },
          { key: 'total_amount', label: 'Amount', render: (row) => money(row.total_amount) },
          ...(canRemove ? [{
            key: 'remove',
            label: '',
            render: (row) => <RemoveLink onPress={async () => {
              try {
                await api(`/api/clients/${row.doc_no}`, { method: 'DELETE' });
                if (form.docNo === row.doc_no) {
                  jobRef.current = '';
                  setForm(empty());
                  setItems([]);
                  setImages([]);
                }
                setMessage('Job removed. It stays in the database but is hidden from the desk and reports.');
                await loadPending();
              } catch (e) { noteError(e.message); }
            }} />,
          }] : []),
        ]}
        rows={rows}
        onPressRow={(row) => openJob(row.doc_no).catch((e) => setError(e.message))}
        empty="No pending jobs."
      />
    );
  }
}

function groupByDate(rows) {
  const groups = [];
  rows.forEach((row) => {
    const date = String(row.date || '').slice(0, 10) || 'No date';
    const last = groups[groups.length - 1];
    if (!last || last.date !== date) groups.push({ date, rows: [row] });
    else last.rows.push(row);
  });
  return groups;
}

function StoredImage({ image, onRemove }) {
  const firebase = fileUrl(image.url);
  const copy = fileUrl(`/api/media/images/${image.id}`);
  const [uri, setUri] = useState(firebase || copy);
  const label = image.type || 'Photo';
  return (
    <View>
      <Image
        source={{ uri }}
        style={styles.photo}
        resizeMode="contain"
        onError={() => {
          if (uri !== copy) setUri(copy);
        }}
      />
      <Text style={styles.photoType} numberOfLines={1}>{label}</Text>
      {onRemove ? <RemoveLink onPress={onRemove} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { color: colors.ink, fontSize: 12, fontWeight: '800' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  photoWrap: { width: 148, padding: 5 },
  photoWrapPhone: { width: '50%' },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 12, backgroundColor: colors.input },
  photoType: { color: colors.ink, backgroundColor: colors.amber, fontWeight: '800', fontSize: 12, textAlign: 'center', marginTop: 6, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 999, overflow: 'hidden' },
  photoEmpty: { color: colors.muted, padding: 8 },
});
