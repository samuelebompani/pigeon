import assert from 'node:assert/strict';
import test from 'node:test';
import { it } from './i18n/translations';

// Nobody tells Pigeon their gender, and a pigeon has only a name: Italian texts are written so that none is needed.
test('Italian texts never guess the gender of a person or of a named pigeon', () => {
  const texts = Object.entries(it as Record<string, string>);
  const guesses = [
    // ":name è arrivato": essere plus a participle or an adjective agrees with the name.
    /:(name|who|actor|target|username|pigeon|old)\S* (è|si è|non è|sarà|era) (più |già |molto |stat[oa] )?\w+(t|s|r|n)[oa]\b/i,
    /\b(benvenut[oa]|registrat[oa] (?=quando|per)|sei (stat|uscit|entrat|registrat|pront|sicur)[oa])\b/i,
    /\b(te|sé) stess[oa]\b/i,
    // "@:username sbloccato": a bare participle after a name agrees with it too.
    /^@?:(name|who|username|pigeon)\S* \w+(at|it|ut)[oa]\b/i,
    /\b(utent[ei]|amministrator[ei]|proprietari[oa]?|lui o lei|gli altri|agli altri)\b/i,
  ];
  // The legal text and technical notes speak of things and devices.
  const about = texts.filter(([key]) => !key.startsWith('legal.'));
  for (const [key, text] of about) for (const guess of guesses) assert.doesNotMatch(text.replace(/gli altri dispositivi/gi, ''), guess, key);
});
