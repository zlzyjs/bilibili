// Offline UI checks; no registration requests or database access.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/login.js', 'utf8');
const status = { textContent: '' };
const fields = Object.fromEntries(['phone', 'name', 'captcha', 'password', 'confirmation'].map(name => [name, {
  invalid: false, setAttribute() { this.invalid = true; }
}]));
const context = vm.createContext({
  el: () => status,
  registerForm: { elements: { namedItem: field => fields[field] } }
});
vm.runInContext(source.slice(source.indexOf('function showRegistrationError('), source.indexOf('function resetRegistrationValidation(')), context);
for (const used of [['phone'], ['name'], ['phone', 'name']]) {
  status.textContent = '';
  Object.values(fields).forEach(field => { field.invalid = false; });
  const messages = { phone: '该手机号已被使用', name: '该昵称已被使用' };
  context.showRegistrationServerError({ status: 409, fieldErrors: Object.fromEntries(used.map(field => [field, messages[field]])) });
  for (const field of ['phone', 'name']) assert.equal(fields[field].invalid, used.includes(field));
  assert.equal(status.textContent, used.map(field => messages[field]).join('；'));
}
status.textContent = '';
context.showRegistrationServerError({ status: 400, message: '验证码错误或已过期，请刷新重试' });
assert.equal(fields.captcha.invalid, true);
assert.equal(status.textContent, '验证码错误或已过期，请刷新重试');
console.log('PASS: phone/nickname errors target the correct fields, both conflicts shown, captcha errors preserved.');
