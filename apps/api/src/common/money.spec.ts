import { describe, expect, it } from 'vitest';
import {
  MAX_SAFE_PAISE,
  MIN_SAFE_PAISE,
  assertSafePaise,
  bigintToPaise,
  paiseToBigint,
} from './money';

describe('money helpers (BIGINT paise boundary)', () => {
  describe('bigintToPaise', () => {
    it('converts safe bigints to integer paise numbers', () => {
      expect(bigintToPaise(0n)).toBe(0);
      expect(bigintToPaise(118050n)).toBe(118050);
      expect(bigintToPaise(-500n)).toBe(-500);
      expect(bigintToPaise(MAX_SAFE_PAISE)).toBe(Number.MAX_SAFE_INTEGER);
      expect(bigintToPaise(MIN_SAFE_PAISE)).toBe(Number.MIN_SAFE_INTEGER);
    });

    it('rejects overflow above MAX_SAFE_PAISE', () => {
      expect(() => bigintToPaise(MAX_SAFE_PAISE + 1n)).toThrow();
    });

    it('rejects underflow below MIN_SAFE_PAISE', () => {
      expect(() => bigintToPaise(MIN_SAFE_PAISE - 1n)).toThrow();
    });
  });

  describe('paiseToBigint', () => {
    it('converts safe integer paise numbers to bigint', () => {
      expect(paiseToBigint(0)).toBe(0n);
      expect(paiseToBigint(118050)).toBe(118050n);
      expect(paiseToBigint(-500)).toBe(-500n);
      expect(paiseToBigint(Number.MAX_SAFE_INTEGER)).toBe(MAX_SAFE_PAISE);
      expect(paiseToBigint(Number.MIN_SAFE_INTEGER)).toBe(MIN_SAFE_PAISE);
    });

    it('rejects floats', () => {
      expect(() => paiseToBigint(12.34)).toThrow();
      expect(() => paiseToBigint(0.1)).toThrow();
      expect(() => paiseToBigint(-1.5)).toThrow();
    });

    it('rejects NaN and Infinity', () => {
      expect(() => paiseToBigint(Number.NaN)).toThrow();
      expect(() => paiseToBigint(Number.POSITIVE_INFINITY)).toThrow();
      expect(() => paiseToBigint(Number.NEGATIVE_INFINITY)).toThrow();
    });

    it('rejects unsafe integers beyond IEEE-754 safe bounds', () => {
      expect(() => paiseToBigint(Number.MAX_SAFE_INTEGER + 1)).toThrow();
      expect(() => paiseToBigint(Number.MIN_SAFE_INTEGER - 1)).toThrow();
    });
  });

  describe('assertSafePaise', () => {
    it('returns valid safe integer paise unchanged', () => {
      expect(assertSafePaise(0)).toBe(0);
      expect(assertSafePaise(250000)).toBe(250000);
      expect(assertSafePaise(-100)).toBe(-100);
    });

    it('rejects floats, NaN, Infinity, unsafe integers, and non-numbers', () => {
      expect(() => assertSafePaise(99.99)).toThrow();
      expect(() => assertSafePaise(Number.NaN)).toThrow();
      expect(() => assertSafePaise(Number.POSITIVE_INFINITY)).toThrow();
      expect(() => assertSafePaise(Number.NEGATIVE_INFINITY)).toThrow();
      expect(() => assertSafePaise(Number.MAX_SAFE_INTEGER + 2)).toThrow();
      expect(() => assertSafePaise('1000' as unknown as number)).toThrow();
      expect(() => assertSafePaise(null as unknown as number)).toThrow();
    });
  });
});
