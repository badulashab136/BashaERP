import { describe, expect, it } from 'vitest';
import { chooseCompany, companyFormError, type Membership } from './companyChoice';

const a: Membership = { companyId: 'a', name: 'Soudal', vatNumber: null, role: 'admin', logoUrl: null };
const b: Membership = { companyId: 'b', name: 'Kayal', vatNumber: null, role: 'viewer', logoUrl: null };

describe('chooseCompany', () => {
  it('asks to create a company when the user has none', () => {
    expect(chooseCompany([], null)).toEqual({ kind: 'none' });
  });

  it('opens the only company directly', () => {
    expect(chooseCompany([a], null)).toEqual({ kind: 'open', companyId: 'a' });
  });

  it('opens the remembered company when there are several', () => {
    expect(chooseCompany([a, b], 'b')).toEqual({ kind: 'open', companyId: 'b' });
  });

  it('asks the user to pick when several companies and none remembered', () => {
    expect(chooseCompany([a, b], null)).toEqual({ kind: 'pick' });
  });

  it('ignores a remembered company the user no longer belongs to', () => {
    expect(chooseCompany([a], 'gone')).toEqual({ kind: 'open', companyId: 'a' });
    expect(chooseCompany([a, b], 'gone')).toEqual({ kind: 'pick' });
  });
});

describe('companyFormError', () => {
  it('requires a name', () => {
    expect(companyFormError('   ', '')).toBe('Enter the company name.');
  });

  it('accepts a name with no VAT number', () => {
    expect(companyFormError('Soudal Trading Co.', '')).toBeNull();
  });

  it('accepts a 15-digit VAT number', () => {
    expect(companyFormError('Soudal', '300000000000003')).toBeNull();
  });

  it('rejects a VAT number that is not 15 digits', () => {
    expect(companyFormError('Soudal', '12345')).toBe('VAT number must be 15 digits.');
  });
});
