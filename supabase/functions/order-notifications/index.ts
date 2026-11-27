import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

function injectedKey(name: string, legacyName: string, keysName: string) {
  const direct = Deno.env.get(name) || Deno.env.get(legacyName);
  if (direct) return direct;
  try { return JSON.parse(Deno.env.get(keysName) || '{}').default || ''; } catch { return ''; }
}

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const publishableKey = injectedKey('SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
const secretKey = injectedKey('SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
const admin = createClient(supabaseUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

function formatMoney(value: number) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value || 0);
}
function htmlEscape(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}
function guestCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}
function randomSalt() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
async function codeHash(salt: string, code: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${code.trim().toUpperCase()}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
function summaryText(order: any) {
  const items = (order.items || []).map((item: any) => `- ${item.product_name} x${item.quantity}: ${formatMoney(item.subtotal)}`).join('\n');
  const shipping = order.delivery_fee_status === 'confirmed' ? formatMoney(order.delivery_fee) : 'menunggu konfirmasi admin';
  return [
    `Pesanan ${order.order_number}`,
    `Pelanggan: ${order.recipient_name}`,
    `Jenis pesanan: ${order.source === 'guest' ? 'Guest checkout' : 'Akun pelanggan'}`,
    `WhatsApp: ${order.recipient_phone}`,
    'Menu:', items,
    `Subtotal: ${formatMoney(order.subtotal)}`,
    `Ongkir: ${shipping}`,
    `Total sementara: ${formatMoney(order.total_amount)}`,
    `Metode: ${order.delivery_method === 'pickup' ? 'Ambil di toko' : 'Delivery'}`,
    `Alamat: ${order.delivery_address || 'Ambil di toko'}`,
    `Waktu: ${new Date(order.created_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}`,
    `Catatan: ${order.notes || '-'}`,
  ].filter(Boolean).join('\n');
}

async function sendEmail(order: any, recipient: string, deliveryId: string) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('RESEND_FROM');
  if (!apiKey || !from || !recipient) return { status: 'failed', error: 'Email belum dikonfigurasi (RESEND_API_KEY, RESEND_FROM, atau email admin kosong).' };
  const summary = summaryText(order);
  const items = (order.items || []).map((item: any) => `<tr><td>${htmlEscape(item.product_name)}</td><td>${item.quantity}</td><td>${formatMoney(item.subtotal)}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;color:#35391f"><h2>Pesanan baru ${htmlEscape(order.order_number)}</h2><p><b>${htmlEscape(order.recipient_name)}</b> · ${htmlEscape(order.recipient_phone)}</p><table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#e9d9c9"><thead><tr><th>Menu</th><th>Jumlah</th><th>Subtotal</th></tr></thead><tbody>${items}</tbody></table><p>Subtotal: <b>${formatMoney(order.subtotal)}</b><br>Ongkir: ${order.delivery_fee_status === 'confirmed' ? formatMoney(order.delivery_fee) : 'Menunggu konfirmasi admin'}<br>Total sementara: <b>${formatMoney(order.total_amount)}</b></p><p>Metode: ${htmlEscape(order.delivery_method)}<br>Alamat: ${htmlEscape(order.delivery_address || 'Ambil di toko')}<br>Waktu: ${htmlEscape(new Date(order.created_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}<br>Catatan: ${htmlEscape(order.notes || '-')}</p><pre style="white-space:pre-wrap">${htmlEscape(summary)}</pre></div>`;
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `mori-order/${deliveryId}` },
    body: JSON.stringify({ from, to: [recipient], subject: `Pesanan baru ${order.order_number} · Mori Bites`, html }),
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) return { status: 'failed', code: result.status, error: payload.message || JSON.stringify(payload) };
  return { status: 'sent', code: result.status, messageId: payload.id };
}

async function sendWhatsApp(order: any, recipient: string, deliveryId: string) {
  const token = Deno.env.get('WHATSAPP_ACCESS_TOKEN');
  const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
  const version = Deno.env.get('WHATSAPP_API_VERSION');
  const template = Deno.env.get('WHATSAPP_TEMPLATE_NAME');
  const language = Deno.env.get('WHATSAPP_TEMPLATE_LANGUAGE') || 'id';
  if (!token || !phoneNumberId || !version || !template || !recipient) {
    return { status: 'failed', error: 'WhatsApp belum dikonfigurasi (token, phone number ID, versi API, template, dan nomor admin diperlukan).' };
  }
  const result = await fetch(`https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: recipient.replace(/[^\d]/g, ''), type: 'template',
      template: { name: template, language: { code: language }, components: [{ type: 'body', parameters: [{ type: 'text', text: summaryText(order).slice(0, 1024) }] }] },
    }),
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) return { status: 'failed', code: result.status, error: payload.error?.message || JSON.stringify(payload) };
  return { status: 'sent', code: result.status, messageId: payload.messages?.[0]?.id };
}

async function sendDelivery(delivery: any, order: any, allowRetry = false, allowUncertain = false) {
  const { data: claimed, error: claimError } = await admin.rpc('claim_notification_delivery', {
    p_delivery_id: delivery.id, p_allow_retry: allowRetry, p_allow_uncertain: allowUncertain,
  });
  if (claimError) return { channel: delivery.channel, status: 'failed', error: claimError.message };
  if (!claimed) return { channel: delivery.channel, status: delivery.status, skipped: true };
  const attemptNo = claimed.attempts;
  const { data: attempt } = await admin.from('notification_attempts').insert({
    delivery_id: delivery.id, attempt_number: attemptNo, status: 'processing',
  }).select('id').single();
  let result: any;
  try {
    result = delivery.channel === 'email'
      ? await sendEmail(order, delivery.recipient || '', delivery.id)
      : await sendWhatsApp(order, delivery.recipient || '', delivery.id);
  } catch (error) {
    result = { status: 'uncertain', error: error instanceof Error ? error.message : String(error) };
  }
  const finalStatus = result.status;
  await admin.from('notification_deliveries').update({
    status: finalStatus, provider_message_id: result.messageId || null,
    last_error: result.error ? String(result.error).slice(0, 2000) : null, updated_at: new Date().toISOString(),
  }).eq('id', delivery.id).eq('status', 'processing');
  if (attempt?.id) await admin.from('notification_attempts').update({
    status: finalStatus, response_code: result.code || null, provider_message_id: result.messageId || null,
    error_message: result.error ? String(result.error).slice(0, 2000) : null,
  }).eq('id', attempt.id);
  return { channel: delivery.channel, status: finalStatus, error: result.error || null };
}

async function loadOrder(orderId: string) {
  const { data, error } = await admin.from('orders').select('id,order_number,customer_email,source,recipient_name,recipient_phone,delivery_address,delivery_method,subtotal,delivery_fee,delivery_fee_status,total_amount,order_status,notes,created_at,cancellation_deadline,order_items(product_name,product_price,quantity,subtotal)').eq('id', orderId).single();
  if (error) throw error;
  return { ...data, items: data.order_items || [] };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed' }, 405);
  if (!supabaseUrl || !publishableKey || !secretKey) return response({ error: 'Konfigurasi Supabase Edge Function belum lengkap.' }, 500);
  const bearer = request.headers.get('Authorization') || '';
  const token = bearer.startsWith('Bearer ') ? bearer.slice(7) : '';
  let body: any;
  try { body = await request.json(); } catch { return response({ error: 'Isi permintaan tidak valid.' }, 400); }

  let user: any = null;
  if (token && token !== publishableKey && token !== secretKey && !token.startsWith('sb_publishable_') && !token.startsWith('sb_secret_')) {
    const authClient = createClient(supabaseUrl, publishableKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData.user) return response({ error: 'Sesi login tidak valid.' }, 401);
    user = authData.user;
  }

  try {
    if (body.action === 'retry') {
      if (!user) return response({ error: 'Silakan masuk sebagai admin.' }, 401);
      if (user.app_metadata?.provider !== 'email') return response({ error: 'Akses admin memerlukan login email/password admin.' }, 403);
      const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).single();
      if (profile?.role !== 'admin') return response({ error: 'Hanya admin yang dapat mencoba ulang notifikasi.' }, 403);
      if (!body.order_id) return response({ error: 'Nomor pesanan tidak ditemukan.' }, 400);
      const order = await loadOrder(body.order_id);
      const { data: deliveries, error } = await admin.from('notification_deliveries').select('*').eq('order_id', order.id).in('status', body.allow_uncertain ? ['failed','uncertain'] : ['failed']);
      if (error) throw error;
      const results = await Promise.all((deliveries || []).map((item: any) => sendDelivery(item, order, true, body.allow_uncertain === true)));
      return response({ ok: true, order_number: order.order_number, deliveries: results });
    }

    if (body.action === 'track' || body.action === 'claim' || body.action === 'cancel_guest') {
      const isClaim = body.action === 'claim';
      const isCancel = body.action === 'cancel_guest';
      if (isClaim && (!user || user.app_metadata?.provider !== 'google')) return response({ error: 'Masuk dengan Google untuk mengklaim pesanan.' }, 401);
      if (!body.order_number || typeof body.claim_code !== 'string' || !/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/i.test(body.claim_code)) {
        return response({ error: 'Nomor pesanan atau kode klaim tidak cocok.' }, 400);
      }
      const { data: order, error: orderLookupError } = await admin.from('orders').select('id,order_number,user_id,customer_email,source,guest_claim_salt,guest_claim_hash,recipient_name,delivery_method,delivery_fee_status,delivery_fee,total_amount,order_status,created_at,cancellation_deadline,order_items(product_name,quantity,subtotal)').eq('order_number',String(body.order_number).trim().toUpperCase()).maybeSingle();
      if (orderLookupError || !order || (order.source !== 'guest' && order.source !== 'account')) return response({ error: 'Nomor pesanan atau kode klaim tidak cocok.' }, 404);
      if (order.source === 'account') {
        if (isClaim && order.user_id === user.id) return response({ ok:true,claimed:true });
        return response({ error: 'Pesanan ini sudah terhubung ke akun atau tidak tersedia untuk diklaim.' }, 409);
      }
      if (!order.guest_claim_salt || !order.guest_claim_hash) return response({ error: 'Kode klaim tidak tersedia. Hubungi admin Mori Bites.' }, 404);
      const actorId = user?.id || null;
      const attemptsQuery = admin.from('guest_order_claim_attempts').select('id',{count:'exact',head:true}).eq('order_id',order.id).gte('created_at',new Date(Date.now()-60*60*1000).toISOString());
      const { count: attempts } = actorId ? await attemptsQuery.eq('actor_id',actorId) : await attemptsQuery.is('actor_id',null);
      if ((attempts||0)>=30) return response({ error:'Terlalu banyak percobaan. Coba lagi satu jam lagi.' },429);
      await admin.from('guest_order_claim_attempts').insert({order_id:order.id,actor_id:actorId});
      const submittedHash=await codeHash(order.guest_claim_salt,body.claim_code);
      if (!constantTimeEqual(submittedHash,order.guest_claim_hash)) return response({ error:'Nomor pesanan atau kode klaim tidak cocok.' },401);
      if(isCancel){
        const {data:cancelled,error:cancelError}=await admin.from('orders').update({order_status:'Dibatalkan',cancelled_at:new Date().toISOString(),cancellation_reason:String(body.reason||'Dibatalkan pelanggan').slice(0,1000)}).eq('id',order.id).eq('source','guest').is('user_id',null).eq('order_status','Menunggu konfirmasi').gt('cancellation_deadline',new Date().toISOString()).select('id').maybeSingle();
        if(cancelError)return response({error:cancelError.message},409);
        if(!cancelled)return response({error:'Batas 15 menit sudah lewat atau pesanan mulai diproses.'},409);
        return response({ok:true,cancelled:true});
      }
      if (isClaim) {
        const { data: existingProfile } = await admin.from('profiles').select('id').eq('id',user.id).maybeSingle();
        if (!existingProfile) return response({ error:'Profil pelanggan belum siap. Coba masuk kembali.' },409);
        const { data: claimed,error:claimError }=await admin.from('orders').update({user_id:user.id,customer_email:user.email,source:'account',guest_claim_salt:null,guest_claim_hash:null}).eq('id',order.id).eq('source','guest').is('user_id',null).select('id').maybeSingle();
        if (claimError) return response({error:claimError.message},409);
        if (!claimed) return response({error:'Pesanan baru saja diklaim oleh akun lain.'},409);
        return response({ok:true,claimed:true});
      }
      return response({ok:true,order:{order_number:order.order_number,recipient_name:order.recipient_name,delivery_method:order.delivery_method,delivery_fee_status:order.delivery_fee_status,delivery_fee:order.delivery_fee,total_amount:order.total_amount,order_status:order.order_status,created_at:order.created_at,cancellation_deadline:order.cancellation_deadline,items:order.order_items||[]}});
    }

    if (body.action !== 'create') return response({ error: 'Aksi tidak dikenal.' }, 400);
    const clientOrderKey=String(body.client_order_key||'');
    if(!/^[0-9a-f-]{36}$/i.test(clientOrderKey)) return response({error:'Kunci checkout tidak valid.'},400);
    const isGuest=!user;
    let claimSalt:string|null=null,claimHash:string|null=null,submittedCode:string|null=null;
    if(isGuest){
      submittedCode=String(body.claim_code||'').trim().toUpperCase();
      if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/.test(submittedCode))return response({error:'Kode klaim checkout tidak valid. Muat ulang checkout.'},400);
      claimSalt=randomSalt();claimHash=await codeHash(claimSalt,submittedCode);
    }
    const { data: orderResult, error: orderError } = await admin.rpc('place_mori_order', {
      p_user_id: user?.id||null,
      p_customer_email: user?.email||null,
      p_client_order_key: body.client_order_key,
      p_recipient_name: body.recipient_name,
      p_recipient_phone: body.recipient_phone,
      p_delivery_address: body.delivery_address || null,
      p_delivery_method: body.delivery_method,
      p_notes: body.notes || null,
      p_items: body.items,
      p_guest_claim_salt:claimSalt,
      p_guest_claim_hash:claimHash,
    });
    if (orderError) return response({ error: orderError.message }, 400);
    const orderId = orderResult.id;
    const {data:owner,error:ownerError}=await admin.from('orders').select('user_id,source').eq('id',orderId).single();
    if(ownerError)throw ownerError;
    if((user&&owner.user_id!==user.id)||(!user&&owner.source!=='guest'))return response({error:'Kunci checkout sudah digunakan untuk pesanan lain.'},409);
    const { error: queueError } = await admin.rpc('queue_order_notifications', { p_order_id: orderId });
    if (queueError) throw queueError;
    const order = await loadOrder(orderId);
    const { data: deliveries, error: deliveryError } = await admin.from('notification_deliveries').select('*').eq('order_id', orderId);
    if (deliveryError) throw deliveryError;
    const results = await Promise.all((deliveries || []).filter((item: any) => item.status === 'queued').map((item: any) => sendDelivery(item, order)));
    let returnedClaimCode:string|undefined;
    if(isGuest&&order.source==='guest'&&submittedCode){
      const {data:stored,error:storedError}=await admin.from('orders').select('guest_claim_salt,guest_claim_hash').eq('id',orderId).single();
      if(storedError)return response({error:'Pesanan tersimpan, tetapi kode klaim belum bisa diverifikasi. Ulangi checkout dari sesi yang sama.'},500);
      const retryHash=await codeHash(stored.guest_claim_salt||'',submittedCode);
      if(!constantTimeEqual(retryHash,stored.guest_claim_hash||''))return response({error:'Kunci checkout sudah digunakan untuk pesanan lain. Periksa status dengan kode sebelumnya.'},409);
      returnedClaimCode=submittedCode;
    }
    return response({ ok: true, is_new: orderResult.is_new, order, deliveries: results,claim_code:returnedClaimCode });
  } catch (error) {
    console.error('Order notification workflow failed:', error);
    return response({ error: error instanceof Error ? error.message : 'Terjadi kegagalan pada proses pesanan.' }, 500);
  }
});
