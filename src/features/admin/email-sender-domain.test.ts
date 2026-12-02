import { describe, expect, test } from 'bun:test';
import { emailSenderDomain } from './email-sender-domain';

describe('emailSenderDomain', () => {
  test('reads the exact domain from a sending address or formatted sender', () => {
    expect(emailSenderDomain('access@mail.escala.example')).toBe('mail.escala.example');
    expect(emailSenderDomain('Escala Shop <access@mail.ESCALA.example> ')).toBe(
      'mail.escala.example',
    );
    expect(emailSenderDomain('Escala Shop <access@other.example>')).toBe('other.example');
    expect(emailSenderDomain('access@sub.mail.escala.example')).toBe('sub.mail.escala.example');
  });

  test('rejects values without a complete email address', () => {
    expect(emailSenderDomain('mail.escala.example')).toBeUndefined();
    expect(emailSenderDomain('Escala Shop <access@>')).toBeUndefined();
    expect(emailSenderDomain('@mail.escala.example')).toBeUndefined();
  });
});
