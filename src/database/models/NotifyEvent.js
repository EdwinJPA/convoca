const mongoose = require('mongoose');

const notifyEventSchema = new mongoose.Schema({
  notifyId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  guildId: {
    type: String,
    required: true,
    index: true,
  },
  channelId: {
    type: String,
    required: true,
  },
  messageId: {
    type: String,
    required: true,
  },
  createdBy: {
    type: String,
    required: true,
  },
  message: {
    type: String,
    required: true,
  },
  hora: {
    type: String,
    required: true,
  },
  totalMembers: {
    type: Number,
    default: 0,
  },
  attending: {
    type: [String],
    default: [],
  },
  not_attending: {
    type: [String],
    default: [],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('NotifyEvent', notifyEventSchema);
