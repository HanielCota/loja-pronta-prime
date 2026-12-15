import { describe, expect, it } from 'bun:test';
import { canSeeSllNewArea } from './new-area';

const student = { email: 'aluna@exemplo.com', role: 'user' };

describe('canSeeSllNewArea', () => {
  it('mostra para todas quando ligada e para ninguém quando desligada', () => {
    expect(canSeeSllNewArea({ mode: 'on', previewEmails: '', ...student })).toBe(true);
    expect(canSeeSllNewArea({ mode: 'off', previewEmails: 'aluna@exemplo.com', ...student })).toBe(
      false,
    );
    expect(
      canSeeSllNewArea({ mode: 'off', previewEmails: '', email: 'a@b.c', role: 'admin' }),
    ).toBe(false);
  });

  it('na prévia, mostra para admins e para os e-mails da lista', () => {
    expect(
      canSeeSllNewArea({ mode: 'preview', previewEmails: '', email: null, role: 'admin' }),
    ).toBe(true);
    expect(
      canSeeSllNewArea({
        mode: 'preview',
        previewEmails: ' outra@exemplo.com , ALUNA@exemplo.com',
        ...student,
      }),
    ).toBe(true);
    expect(
      canSeeSllNewArea({ mode: 'preview', previewEmails: 'outra@exemplo.com', ...student }),
    ).toBe(false);
    expect(canSeeSllNewArea({ mode: 'preview', previewEmails: ',', email: '', role: 'user' })).toBe(
      false,
    );
  });
});
