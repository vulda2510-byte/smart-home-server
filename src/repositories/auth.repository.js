// src/repositories/auth.repository.js
const { User } = require('../models');

class AuthRepository {
    async findUserForLogin(email) {
        return User.findOne({ where: { email } });
    }

    async createUser(userData) {
        return User.create(userData);
    }

    async getUserProfile(userId) {
        return User.findByPk(userId);
    }
}

module.exports = new AuthRepository();
