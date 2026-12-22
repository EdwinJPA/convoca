const mongoose = require('mongoose');

const RaidEventSchema = new mongoose.Schema({
  eventId: {
    type: String,
    required: true,
    unique: true
  },
  guildId: {
    type: String,
    required: true
  },
  channelId: {
    type: String,
    required: true
  },
  messageId: {
    type: String,
    required: false
  },
  templateName: {
    type: String,
    required: true
  },
  title: {
    type: String,
    required: true
  },
  description: String,
  time: String,
  eventTimestamp: Number,
  color: String,
  image: String,
  imageSpacerUrl: String,
  reminder: String,
  rolesToNotify: [String],
  rolesToJoin: [String],
  excludedRoleIds: [String],
  leaderId: {
    type: String,
    required: false
  },

  threadEnabled: {
    type: Boolean,
    default: false
  },
  threadId: {
    type: String,
    default: null
  },
  voiceChannelId: {
    type: String,
    default: null
  },
  voiceCategoryId: {
    type: String,
    default: null
  },
  voiceVisibilityRoleId: {
    type: String,
    default: null
  },

  stateVersion: {
    type: Number,
    default: 1
  },
  groups: [{
    groupKey: String,
    displayName: String,
    emoji: String,
    maxPlayers: Number,
    order: Number
  }],
  slots: [{
    slotId: String,
    groupKey: String,
    itemIndex: Number,
    weaponName: String,
    label: String,
    emoji: String,
    units: Number,
    url: String,
    disabled: { type: Boolean, default: false },
    users: [{
      userId: String,
      username: String,
      joinedAt: { type: Date, default: Date.now }
    }]
  }],
  waitlist: [{
    userId: String,
    username: String,
    slotIds: [String],
    createdAt: { type: Date, default: Date.now }
  }],
  cannotGo: [{
    userId: String,
    username: String,
    at: { type: Date, default: Date.now }
  }],
  looters: {
    max: { type: Number, default: 0 },
    users: [{
      userId: String,
      username: String,
      at: { type: Date, default: Date.now }
    }]
  },
  fullNotificationSent: {
    type: Boolean,
    default: false
  },

  attendance: {
    absent: [{
      userId: String,
      username: String,
      at: { type: Date, default: Date.now }
    }],
    updatedBy: String,
    updatedAt: Date
  },
  closedBy: String,
  closedAt: Date,

  startedBy: String,
  startedAt: Date,

  status: {
    type: String,
    default: 'active',
    enum: ['active', 'started', 'closed']
  },
  embedSnapshot: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  disabledWeapons: [{ type: String }],
  weaponOverrides: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

RaidEventSchema.pre('save', function updateTimestamp() {
  this.updatedAt = Date.now();
});

module.exports = mongoose.model('RaidEvent', RaidEventSchema);
