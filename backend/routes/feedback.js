const express = require('express');
const { body, validationResult } = require('express-validator');
const Feedback = require('../models/Feedback');
const { authMiddleware, adminMiddleware, optionalAuthMiddleware } = require('../middleware/auth');
const router = express.Router();

// Validation Middleware
const validateFeedback = [
    body('feedback').trim().isLength({ min: 10, max: 2000 }).withMessage('Feedback must be between 10 and 2000 characters'),
    body('rating').optional().isInt({ min: 1, max: 5 }).withMessage('Rating must be an integer between 1 and 5'),
];

const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
    }
    next();
};

// @route   POST /api/feedback
// @desc    Submit user feedback
// @access  Private (or public if we allow anonymous feedback)
router.post('/', optionalAuthMiddleware, validateFeedback, handleValidationErrors, async (req, res, next) => {
    try {
        const { feedback, rating, deviceInfo } = req.body;
        const newFeedback = new Feedback({
            feedback,
            rating,
            deviceInfo,
            user: req.user ? req.user.userId : null
        });
        await newFeedback.save();
        res.status(201).json({ success: true, message: 'Feedback submitted successfully' });
    } catch (error) {
        next(error);
    }
});

// @route   GET /api/feedback
// @desc    Get all feedback (for admin)
// @access  Private (Admin only)
router.get('/', authMiddleware, adminMiddleware, async (req, res, next) => {
    try {
        const feedbacks = await Feedback.find().populate('user', 'name email').sort({ createdAt: -1 });
        res.json({ success: true, data: { feedbacks } });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
