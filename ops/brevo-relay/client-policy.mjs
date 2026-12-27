// Application credentials replace the shared, full-account provider key.
// Reads needed by existing suppression/reporting logic remain available within
// a capability. Mutations additionally check the brand's senders and resources.
const SCOPES = new Set(['contacts', 'transactional', 'campaigns', 'reporting', 'webhooks', 'templates', 'provisioning']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export class PolicyDenied extends Error { constructor(code = 'client_scope_denied') { super(code); this.code = code; } }
const deny = () => { throw new PolicyDenied(); };
const positive = value => Number.isSafeInteger(value) && value > 0;

export function compileClients(input, legacyToken) {
  if (!Array.isArray(input) || input.length > 32) throw new Error('Invalid relay client configuration');
  const ids = new Set(), tokens = new Set(legacyToken ? [legacyToken] : []);
  return input.map(raw => {
    const fields = ['id', 'token', 'scopes', 'senders', 'senderIds', 'listIds', 'folderIds', 'templateIds', 'webhookHosts', 'webhookPaths', 'attributePrefixes', 'assetHosts', 'campaignPrefix', 'templatePrefix', 'folderName'];
    if (!raw || typeof raw !== 'object' || Object.keys(raw).some(key => !fields.includes(key))) throw new Error('Invalid relay client fields');
    if (!raw || typeof raw.id !== 'string' || !/^[a-z][a-z0-9-]{1,40}$/.test(raw.id) || ids.has(raw.id) || typeof raw.token !== 'string' || !/^[a-f0-9]{64}$/.test(raw.token) || tokens.has(raw.token)) throw new Error('Invalid relay client identity');
    ids.add(raw.id); tokens.add(raw.token);
    if (!Array.isArray(raw.scopes) || !raw.scopes.length || raw.scopes.some(scope => !SCOPES.has(scope))) throw new Error('Invalid relay client scope');
    if (!Array.isArray(raw.senders) || raw.senders.length > 10 || raw.senders.some(email => typeof email !== 'string' || !EMAIL.test(email))) throw new Error('Invalid relay client sender');
    for (const key of ['senderIds', 'listIds', 'folderIds', 'templateIds']) if (raw[key] !== undefined && (!Array.isArray(raw[key]) || raw[key].length > 500 || !raw[key].every(positive))) throw new Error('Invalid relay resource scope');
    for (const key of ['webhookHosts', 'webhookPaths', 'attributePrefixes', 'assetHosts']) if (raw[key] !== undefined && (!Array.isArray(raw[key]) || raw[key].length > 30 || raw[key].some(value => typeof value !== 'string' || !value || value.length > 255))) throw new Error('Invalid relay namespace');
    for (const key of ['campaignPrefix', 'templatePrefix', 'folderName']) if (raw[key] !== undefined && (typeof raw[key] !== 'string' || !raw[key] || raw[key].length > 150)) throw new Error('Invalid relay namespace');
    if (raw.scopes.includes('campaigns') && (!raw.campaignPrefix || !raw.senders.length)) throw new Error('Campaign identity is required');
    return { ...raw, senders: raw.senders.map(email => email.toLowerCase()), scopes: new Set(raw.scopes), senderIds: raw.senderIds || [], listIds: raw.listIds || [], folderIds: raw.folderIds || [], templateIds: raw.templateIds || [], webhookHosts: raw.webhookHosts || [], webhookPaths: raw.webhookPaths || [], attributePrefixes: raw.attributePrefixes || [], assetHosts: raw.assetHosts || [] };
  });
}

function senderAllowed(client, sender) {
  if (!sender || typeof sender !== 'object' || sender.email === undefined && sender.id === undefined) return false;
  return (sender.email === undefined || typeof sender.email === 'string' && client.senders.includes(sender.email.toLowerCase()))
    && (sender.id === undefined || positive(sender.id) && client.senderIds.includes(sender.id));
}
function callbackAllowed(client, value) {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !u.port && client.webhookHosts.includes(u.hostname) && client.webhookPaths.includes(u.pathname); } catch { return false; }
}
function objectBody(body) { if (!body || typeof body !== 'object' || Array.isArray(body)) deny(); return body; }
function keysWithin(body, allowed) { if (Object.keys(objectBody(body)).some(key => !allowed.includes(key))) deny(); }

// lookup is a fixed-host GET supplied by the server. It does not log bodies or
// retry. Ownership is checked afresh before each resource mutation.
export async function authoriseClient({ client, method, url, body, lookup }) {
  const path = url.pathname.slice(3), has = scope => client.scopes.has(scope);
  const metadata = /^\/(?:account|senders)$/.test(path) || /^\/senders\/domains\/[^/]+$/.test(path);
  if (method === 'GET' && metadata) return;
  const list = async id => {
    id = Number(id); if (!positive(id)) deny();
    if (client.listIds.includes(id)) return;
    const remote = await lookup('/contacts/lists/' + id);
    if (!client.folderIds.includes(remote.folderId)) deny();
  };
  const lists = async ids => {
    if (!Array.isArray(ids) || ids.length > 500 || !ids.every(positive)) deny();
    for (const id of new Set(ids)) await list(id);
  };
  const ownedCampaign = async (id, sending = false) => {
    const remote = await lookup('/emailCampaigns/' + id);
    if (!senderAllowed(client, remote.sender) || !String(remote.name || '').startsWith(client.campaignPrefix)) deny();
    if (sending) {
      const recipients = remote.recipients || {};
      if (recipients.segmentIds?.length || recipients.segments?.length || recipients.exclusionSegmentIds?.length) deny();
      const ids = recipients.listIds || recipients.lists?.map(value => typeof value === 'number' ? value : value.id) || [];
      if (!ids.length) deny(); await lists(ids);
    }
  };
  if (has('contacts')) {
    if (method === 'GET' && path === '/contacts/attributes') return;
    let match = path.match(/^\/contacts\/lists\/(\d+)(?:\/contacts(?:\/(add|remove))?)?$/);
    if (match && (method === 'GET' || method === 'POST' && match[2])) {
      await list(match[1]);
      if (method === 'POST') { keysWithin(body, ['emails', 'ids']); if (!Array.isArray(body.emails) && !Array.isArray(body.ids)) deny(); }
      return;
    }
    if (method === 'GET' && /^\/contacts\/folders\/\d+(?:\/lists)?$/.test(path)) { if (!client.folderIds.includes(Number(path.split('/')[3]))) deny(); return; }
    if (method === 'POST' && path === '/contacts/lists') {
      objectBody(body); if (!client.folderIds.includes(body.folderId) || client.campaignPrefix && !String(body.name || '').startsWith(client.campaignPrefix)) deny(); return;
    }
    if (method === 'GET' && /^\/contacts\/[^/]+$/.test(path) && !['/contacts/attributes', '/contacts/folders', '/contacts/lists'].includes(path)) return;
    if (method === 'POST' && path === '/contacts' || method === 'PUT' && /^\/contacts\/[^/]+$/.test(path) && !['/contacts/attributes', '/contacts/folders', '/contacts/lists'].includes(path)) {
      keysWithin(body, ['email', 'attributes', 'listIds', 'unlinkListIds', 'updateEnabled']);
      if (method === 'POST' && (!Array.isArray(body.listIds) || !body.listIds.length)) deny();
      if (body.listIds !== undefined) await lists(body.listIds);
      if (body.unlinkListIds !== undefined) await lists(body.unlinkListIds);
      return;
    }
  }
  if (has('transactional') && method === 'POST' && path === '/smtp/email') {
    if (!senderAllowed(client, objectBody(body).sender)) deny();
    if (Array.isArray(body.messageVersions) && body.messageVersions.some(version => !version || typeof version !== 'object' || version.sender && !senderAllowed(client, version.sender))) deny();
    if (body.templateId !== undefined && !client.templateIds.includes(body.templateId)) deny();
    return;
  }
  if (has('campaigns')) {
    if (method === 'GET' && /^\/emailCampaigns(?:\/\d+(?:\/[^/]+)?)?$/.test(path)) return;
    if (method === 'POST' && path === '/emailCampaigns') {
      objectBody(body); if (!senderAllowed(client, body.sender) || !String(body.name || '').startsWith(client.campaignPrefix)) deny();
      if (body.recipients) { keysWithin(body.recipients, ['listIds', 'segmentIds', 'exclusionListIds', 'exclusionSegmentIds']); if (body.recipients.segmentIds?.length || body.recipients.exclusionListIds?.length || body.recipients.exclusionSegmentIds?.length) deny(); await lists(body.recipients.listIds || []); }
      return;
    }
    const match = path.match(/^\/emailCampaigns\/(\d+)(?:\/(sendNow|sendTest))?$/);
    if (match && (method === 'PUT' && !match[2] || method === 'POST' && match[2])) {
      await ownedCampaign(match[1], match[2] === 'sendNow'); body = body ?? {}; objectBody(body);
      if (body.sender && !senderAllowed(client, body.sender) || body.name !== undefined && !String(body.name).startsWith(client.campaignPrefix)) deny();
      if (body.recipients) { keysWithin(body.recipients, ['listIds', 'segmentIds', 'exclusionListIds', 'exclusionSegmentIds']); if (body.recipients.segmentIds?.length || body.recipients.exclusionListIds?.length || body.recipients.exclusionSegmentIds?.length) deny(); await lists(body.recipients.listIds || []); }
      return;
    }
  }
  if (has('reporting') && method === 'GET' && /^\/smtp\/statistics\/(events|aggregatedReport|reports)$/.test(path)) return;
  if (has('webhooks')) {
    if (method === 'GET' && /^\/webhooks(?:\/\d+)?$/.test(path)) return;
    const match = path.match(/^\/webhooks\/(\d+)$/);
    if (method === 'POST' && path === '/webhooks' || method === 'PUT' && match) {
      if (!callbackAllowed(client, objectBody(body).url)) deny();
      if (match && !callbackAllowed(client, (await lookup('/webhooks/' + match[1])).url)) deny();
      return;
    }
  }
  if (has('templates')) {
    const match = path.match(/^\/smtp\/templates\/(\d+)$/);
    if (match && ['GET', 'PUT'].includes(method) && client.templateIds.includes(Number(match[1]))) {
      if (method === 'PUT') { objectBody(body); if (body.sender && !senderAllowed(client, body.sender)) deny(); }
      return;
    }
  }
  if (has('provisioning')) {
    if (method === 'GET' && ['/contacts/folders', '/contacts/attributes', '/smtp/templates'].includes(path)) return;
    if (method === 'POST' && path === '/contacts/folders') { if (objectBody(body).name !== client.folderName) deny(); return; }
    if (method === 'POST' && path === '/senders') { if (!client.senders.includes(String(objectBody(body).email || '').toLowerCase())) deny(); return; }
    if (method === 'PUT' && /^\/senders\/domains\/[^/]+\/authenticate$/.test(path)) {
      if (!client.senders.some(email => email.split('@')[1] === path.split('/')[3])) deny(); return;
    }
    const attribute = path.match(/^\/contacts\/attributes\/normal\/([^/]+)$/);
    if (method === 'POST' && attribute && client.attributePrefixes.some(prefix => attribute[1].startsWith(prefix))) return;
    if (method === 'POST' && path === '/emailCampaigns/images') {
      try { const asset = new URL(objectBody(body).imageUrl); if (asset.protocol !== 'https:' || asset.username || asset.password || !client.assetHosts.includes(asset.hostname)) deny(); return; } catch { deny(); }
    }
    if (method === 'POST' && path === '/smtp/templates') {
      if (!senderAllowed(client, objectBody(body).sender) || !String(body.templateName || '').startsWith(client.templatePrefix)) deny(); return;
    }
    const template = path.match(/^\/smtp\/templates\/(\d+)$/);
    if (template && ['GET', 'PUT'].includes(method)) {
      const remote = await lookup(path); if (!senderAllowed(client, remote.sender) || !String(remote.name || remote.templateName || '').startsWith(client.templatePrefix)) deny();
      if (method === 'PUT' && body.sender && !senderAllowed(client, body.sender)) deny(); return;
    }
  }
  deny();
}
