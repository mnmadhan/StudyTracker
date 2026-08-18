// src/services/StorageService.js
import { Preferences } from '@capacitor/preferences';

export const StorageService = {
  // Save data
  async set(key, value) {
    await Preferences.set({
      key: key,
      value: JSON.stringify(value)
    });
  },

  // Get data
  async get(key) {
    const { value } = await Preferences.get({ key });
    return value ? JSON.parse(value) : null;
  },

  // Remove data
  async remove(key) {
    await Preferences.remove({ key });
  },

  // Clear all
  async clear() {
    await Preferences.clear();
  }
};