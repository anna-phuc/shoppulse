import { base } from '@shoppulse/config/eslint';
import { defineConfig } from 'eslint/config';

export default defineConfig({ ignores: ['results/**', '.profile/**'] }, base);
