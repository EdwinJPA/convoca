const mongoose = require('mongoose');

const templateSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    required: true
  },
  image: {
    type: String,
    default: ""
  },
  color: {
    type: String,
    default: ""
  },
  url: {
    type: String,
    default: ""
  },
  roles: {
    type: [String],
    default: []
  },
  notifyAll: {
    type: Boolean,
    default: false
  },
  reminder: {
    type: String,
    default: ""
  },
  weapons: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  serverId: {
    type: String,
    required: true,
    index: true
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

templateSchema.index(
  { serverId: 1, title: 1 },
  {
    unique: true,
    name: 'uniq_template_server_title_ci',
    collation: { locale: 'es', strength: 2 }
  }
);

templateSchema.pre('save', function updateTimestamp() {
  this.updatedAt = Date.now();
});

module.exports = mongoose.model('Template', templateSchema);
