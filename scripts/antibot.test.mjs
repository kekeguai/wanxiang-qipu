import assert from 'node:assert/strict';
import { assertCaptureBatchComplete, assertNoAntiBotResponse, findRejectedCapture, isAntiBotMessage } from './lib/antibot.mjs';
import { captureSequentially, validateLordPage, validateMetaPage } from './lib/meta-capture.mjs';

let pass = 0;
let fail = 0;
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (error) {
    fail++;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

for (const [name, text] of [
  ['HTTP 403', ''], ['HTTP 429', ''], ['42000', 'request code 42000'],
  ['challenge text', '系统异常，请联系站长协助处理'], ['rate limit', 'Too many requests'],
]) {
  await check(`识别 ${name}`, () => {
    if (name === 'HTTP 403') assert.throws(() => assertNoAntiBotResponse({ status: 403 }), /风控拒绝/);
    else if (name === 'HTTP 429') assert.throws(() => assertNoAntiBotResponse({ status: 429 }), /风控拒绝/);
    else assert.equal(isAntiBotMessage(text), true);
  });
}
await check('普通 HTTP 404 不误判为风控', () => assert.doesNotThrow(() => assertNoAntiBotResponse({ status: 404, text: 'not found' })));
await check('普通 HTML 图片正文不误判为风控', () => assert.equal(isAntiBotMessage('<html>not found</html>'), false));
await check('fetch_stats 等待中的 capture 禁止分页继续', () => assert.throws(
  () => assertCaptureBatchComplete({ caps: [], pending: [{ state: 'pending' }] }), /尚未完成/));
await check('fetch_stats 网络失败禁止写快照', () => assert.throws(
  () => assertCaptureBatchComplete({ caps: [], pending: [{ state: 'network-error', error: 'failed' }] }), /网络失败/));
await check('fetch_stats 完整 capture 批次可以继续', () => assert.deepEqual(
  assertCaptureBatchComplete({ caps: [{ status: 200 }], pending: [{ state: 'complete' }] }), [{ status: 200 }]));
await check('fetch_stats 首次成功响应接受', () => assert.equal(findRejectedCapture([{ status: 200, json: { success: true } }]), null));
await check('fetch_stats 后续页风控拒绝被识别', () => assert.match(findRejectedCapture([
  { status: 200, json: { success: true } },
  { status: 200, text: '42000 请求参数异常', json: { success: false } },
]).message, /风控拒绝/));
await check('fetch_stats 普通业务失败停止而非误分类风控', () => {
  const error = findRejectedCapture([{ status: 200, text: '{"success":false}', json: { success: false } }]);
  assert.match(error.message, /返回失败/);
  assert.doesNotMatch(error.message, /风控拒绝/);
});
await check('meta 页面拒绝时后续页面不导航且不消费', async () => {
  let navigations = 0;
  await assert.rejects(captureSequentially([
    { source: 'first' }, { source: 'second' },
  ], async ({ source }) => {
    navigations++;
    return { bodyText: source === 'first' ? '系统异常，请联系站长' : 'valid', cards: [{ title: 'lineup' }] };
  }), /风控拒绝/);
  assert.equal(navigations, 1);
});
await check('meta 空结果不继续导航且不写结果', async () => {
  let navigations = 0;
  await assert.rejects(captureSequentially([{ source: 'empty', requireCards: true }, { source: 'later' }], async () => {
    navigations++;
    return { bodyText: 'valid page', cards: [] };
  }), /空结果/);
  assert.equal(navigations, 1);
});
await check('meta 棋手榜结构检查接受有效榜单', () => {
  const bodyText = `全服排行榜\n${'棋手榜场次\n'.repeat(40)}`;
  assert.equal(validateLordPage(bodyText), bodyText);
});
await check('meta 棋手榜结构检查拒绝空/不完整正文和 HTTP 风控状态', () => {
  assert.throws(() => validateLordPage('无关页面'), /结构无效/);
  assert.throws(() => validateLordPage('系统异常'), /风控拒绝/);
  assert.throws(() => validateLordPage(`\n${'场次\n'.repeat(50)}`, [{ status: 403, type: 'Document', url: 'ranking endpoint' }]), /风控拒绝/);
});
await check('meta 有效阵容页通过', () => validateMetaPage({ bodyText: '阵容列表', cards: [{ title: 'fixture' }] }, 'fixture', { requireCards: true }));

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail) process.exitCode = 1;
