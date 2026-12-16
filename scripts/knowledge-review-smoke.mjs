import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const origin = new URL(process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:4173').origin;
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname), 'Run against an isolated loopback instance');
const suffix = `review-${randomBytes(6).toString('hex')}`;
const password = randomBytes(18).toString('hex');
async function api(path, { method = 'GET', access, body, expected = [200, 201] } = {}) {
  const resp = await fetch(`${origin}/api/v1${path}`, {
    method,
    headers: {
      ...(access ? { Authorization: `Bearer ${access}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await resp.json();
  assert.ok(expected.includes(resp.status), `${method} ${path}: expected ${expected.join('/')}, got ${resp.status} ${payload.message ?? ''}`);
  return payload.data;
}
async function signup(role) {
  const result = await api('/auth/register', {
    method: 'POST',
    body: { email: `${suffix}-${role}@example.test`, password, username: `核验测试 ${role}` },
  });
  return { ...result.user, access: result.tokens.accessToken };
}
const owner = await signup('owner');
const reviewer = await signup('editor');
const reader = await signup('viewer');
const space = await api('/workspaces', { method: 'POST', access: owner.access, body: { name: suffix, slug: suffix } });
for (const [member, role] of [[reviewer, 'EDITOR'], [reader, 'VIEWER']]) {
  await api(`/workspaces/${space.id}/members`, { method: 'POST', access: owner.access, body: { email: member.email, role } });
}
const body = {
  workspaceId: space.id,
  title: '团队规范核验样例',
  initialAst: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '合成样例：开发环境申请需要负责人确认。' }] }] },
};
const doc = await api('/documents', { method: 'POST', access: owner.access, body });
const docPath = `/documents/${doc.id}`;
const path = `${docPath}/knowledge-review`;
await api(`${docPath}/lock`, { method: 'POST', access: owner.access });
const oldLock = await api(path, { access: reader.access });
assert.equal(oldLock.knowledgeReview.status, 'UNVERIFIED');
assert.equal(oldLock.canRecordReview, false);
console.log('PASS 已定稿的存量样例仍未核验');

const assigned = await api(`${path}/maintainer`, { method: 'PUT', access: owner.access, body: { maintainerId: reviewer.id } });
assert.equal(assigned.knowledgeReview.maintainerId, reviewer.id);
const current = await api(path, { access: reviewer.access });
assert.equal(current.canRecordReview, true);
assert.ok(current.reviewableSnapshotId, 'Matching durable snapshot is exposed to the reviewer only');
const reviewed = await api(path, { method: 'POST', access: reviewer.access, body: { decision: 'STILL_VALID', snapshotId: current.reviewableSnapshotId } });
assert.equal(reviewed.knowledgeReview.status, 'VERIFIED');
assert.equal((await api(docPath, { access: owner.access })).isLocked, true);
const batch = await api('/knowledge-reviews/query', { method: 'POST', access: reader.access, body: { docIds: [doc.id] } });
assert.equal(batch.items[0].knowledgeReview.status, 'VERIFIED');
assert.equal(batch.items[0].docId, doc.id);
console.log('PASS 指定维护人核验一个真实已落库的快照，且定稿仍保持只读');

await api(`${docPath}/unlock`, { method: 'POST', access: owner.access });
await api(`${docPath}/title`, { method: 'PATCH', access: owner.access, body: { title: '团队规范核验样例（更新）' } });
assert.equal((await api(path, { access: reader.access })).knowledgeReview.status, 'NEEDS_REVIEW');
console.log('PASS 实质性变更后旧核验不再有效');

const templatesPath = `/workspaces/${space.id}/templates`;
const template = await api(templatesPath, {
  method: 'POST', access: owner.access,
  body: { title: '核验验收的团队模板', sourceDocId: doc.id },
});
const source = (await api(templatesPath, { access: reader.access })).find((row) => row.id === template.id)?.sourceDocument;
assert.deepEqual(source, { id: doc.id, title: '团队规范核验样例（更新）' });
console.log('PASS 团队模板保留可查阅的来源文档');
