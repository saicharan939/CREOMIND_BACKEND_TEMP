const express = require('express');
const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const News = require('../models/News');
const Video = require('../models/Video');
const router = express.Router();

const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
    }
    next();
};

const validateContentInteraction = [
    body('contentId').isMongoId().withMessage('Invalid content ID'),
    body('type').isIn(['news', 'video']).withMessage('Invalid content type'),
];

// @route   POST /api/content/view
// @desc    Track a content view
// @access  Public
router.post('/view', validateContentInteraction, handleValidationErrors, async (req, res, next) => {
    try {
        const { contentId, type } = req.body;
        const Model = type === 'news' ? News : Video;

        // Fire and forget update
        Model.findByIdAndUpdate(contentId, { $inc: { views: 1 } }).exec();

        res.status(200).json({ success: true, message: 'View tracked' });
    } catch (error) {
        // Don't block client for tracking errors
        console.error('View tracking error:', error);
        res.status(200).json({ success: true, message: 'View tracking initiated (error logged)' });
    }
});

// @route   POST /api/content/share
// @desc    Track a content share
// @access  Public
router.post('/share', [
    ...validateContentInteraction,
    body('method').optional().isString()
], handleValidationErrors, async (req, res, next) => {
    try {
        const { contentId, type } = req.body;
        const Model = type === 'news' ? News : Video;

        // Fire and forget update
        Model.findByIdAndUpdate(contentId, { $inc: { shares: 1 } }).exec();

        res.status(200).json({ success: true, message: 'Share tracked' });
    } catch (error) {
        console.error('Share tracking error:', error);
        res.status(200).json({ success: true, message: 'Share tracking initiated (error logged)' });
    }
});

module.exports = router;
