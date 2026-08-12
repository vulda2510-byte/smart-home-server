'use strict';

/**
 * Cache trong tien trinh cho gia tri setting da ep kieu.
 *
 * Khong dung Redis/node-cache vi project chua co dependency nao cho cache
 * (src/config/redis.js chi la file rong) va quy mo Sprint 9 Part 1 khong can
 * cache phan tan. CHI setting.service duoc doc/ghi Map nay - khong module nao
 * khac tu dung cache rieng.
 */
class SettingCache {
    constructor() {
        this.store = new Map();
    }

    get(key) {
        return this.store.has(key) ? this.store.get(key) : undefined;
    }

    set(key, value) {
        this.store.set(key, value);
    }

    invalidate(key) {
        this.store.delete(key);
    }

    clear() {
        this.store.clear();
    }
}

module.exports = new SettingCache();
