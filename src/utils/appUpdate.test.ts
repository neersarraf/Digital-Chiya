import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSemver,
  isNewerVersion,
  isSafeUpdateDownloadUrl,
  normalizeVersionString,
} from './appUpdate';

test('normalizeVersionString cleans prefixes and partial versions', () => {
  assert.equal(normalizeVersionString('v1.2.3'), '1.2.3');
  assert.equal(normalizeVersionString('2.1'), '2.1.0');
  assert.equal(normalizeVersionString('1.4.2-beta.1'), '1.4.2');
  assert.equal(normalizeVersionString(''), '1.0.0');
});

test('compareSemver and isNewerVersion handle multi-digit patch/minor versions accurately', () => {
  assert.equal(compareSemver('1.0.10', '1.0.2'), 1);
  assert.equal(compareSemver('1.2.0', '1.2.0'), 0);
  assert.equal(compareSemver('1.0.0', '2.0.0'), -1);

  assert.equal(isNewerVersion('1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('v1.1.0', '1.0.9'), true);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('0.9.9', '1.0.0'), false);
  assert.equal(isNewerVersion('', '1.0.0'), false);
});

test('isSafeUpdateDownloadUrl allows https release links and blocks unsafe schemes', () => {
  assert.equal(isSafeUpdateDownloadUrl(''), true);
  assert.equal(
    isSafeUpdateDownloadUrl('https://github.com/siyachiya/app/releases/download/v1.1.0/siya-chiya.apk'),
    true,
  );
  assert.equal(isSafeUpdateDownloadUrl('http://localhost:3000/releases/app.apk'), true);
  assert.equal(isSafeUpdateDownloadUrl('http://insecure.example.com/app.apk'), false);
  assert.equal(isSafeUpdateDownloadUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUpdateDownloadUrl('data:application/vnd.android.package-archive;base64,AAA'), false);
});
