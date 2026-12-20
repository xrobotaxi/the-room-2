// Plus and Pro in the app (testing accounts first). Plus is one AI at a time, picked from a list; Pro is the rooms the app already has.
// What the phone remembers: which view the person chose, whether they have seen the welcome, and whether Sharpen is on.
import { getItem, setItem, delItem } from './store';

// Draft prices, shown on the plan screens. Nothing is charged in a test build.
export const PRICE = { plusWeek: '$8.99', plusYear: '$59.99', proWeek: '$13.99' };
export const PLUS_FEATURES = ['Unlimited messages on fast models', 'ChatGPT, Claude, Gemini and Grok in one list', 'Ready-made bots for study, writing, trips and more', 'Sharpen my idea: the AI asks before it answers'];
export const PRO_FEATURES = ['Several AIs answering in one chat', 'Connect your own AIs', 'Super Collab, Team Research and Work board', 'Everything in Plus'];
export const TIER = { fast: ['Fast', '#ffb347'], mid: ['Mid', '#4da3ff'], top: ['Top', '#c792ea'] };

export const getMode = async () => ((await getItem('mode')) === 'plus' ? 'plus' : 'pro');
export const setMode = (m) => setItem('mode', m === 'plus' ? 'plus' : 'pro');
export const seenWelcome = async () => Boolean(await getItem('ob_done'));
export const setWelcome = (done) => (done ? setItem('ob_done', '1') : delItem('ob_done'));
export const getSharp = async () => (await getItem('plus_sharp')) === '1';
export const setSharp = (on) => setItem('plus_sharp', on ? '1' : '0');
