// Google Play Protect blocks installing an app from a file when it asks for any of these: node --test test/manifest.test.js
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
test('no permission that makes phones refuse the install', () => assert.doesNotMatch(fs.readFileSync(path.resolve(__dirname, '../app/AndroidManifest.xml'), 'utf8'), /_SMS|NOTIFICATION_LISTENER|ACCESSIBILITY/));
