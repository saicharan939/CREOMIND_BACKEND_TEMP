const express = require('express');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const News = require('../models/News');
const Video = require('../models/Video');
const { authMiddleware } = require('../middleware/auth');
const router = express.Router();

// All routes in this file are protected
router.use(authMiddleware);

const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
    }
    next();
};

// --- Profile Routes ---

// @route   PUT /api/user/profile
// @desc    Update user profile
// @access  Private
router.put('/profile', [
    body('name').optional().trim().isLength({ min: 2, max: 50 }),
    body('avatar').optional().isURL(),
], handleValidationErrors, async (req, res, next) => {
    try {
        const { name, avatar } = req.body;
        const fieldsToUpdate = {};
        if (name) fieldsToUpdate.name = name;
        if (avatar) fieldsToUpdate.avatar = avatar;

        const user = await User.findByIdAndUpdate(req.user.userId, { $set: fieldsToUpdate }, { new: true });
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        res.json({ success: true, message: 'Profile updated successfully', data: { user } });
    } catch (error) {
        next(error);
    }
});

// --- Preferences Routes ---

// @route   GET /api/user/preferences
// @desc    Get user preferences
// @access  Private
router.get('/preferences', async (req, res, next) => {
    try {
        const user = await User.findById(req.user.userId).select('preferences');
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        res.json({ success: true, data: { preferences: user.preferences } });
    } catch (error) {
        next(error);
    }
});

// @route   PUT /api/user/preferences
// @desc    Update user preferences
// @access  Private
router.put('/preferences', async (req, res, next) => {
    try {
        const { preferences } = req.body;
        const user = await User.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        // Deep merge preferences
        user.preferences = { ...user.preferences, ...preferences };
        await user.save();
        res.json({ success: true, message: 'Preferences updated', data: { preferences: user.preferences } });
    } catch (error) {
        next(error);
    }
});


// --- Bookmarks Routes ---

// @route   GET /api/user/bookmarks
// @desc    Get user's bookmarks
// @access  Private
router.get('/bookmarks', async (req, res, next) => {
    try {
        const user = await User.findById(req.user.userId)
            .populate({ path: 'bookmarks.news', model: News })
            .populate({ path: 'bookmarks.videos', model: Video });

        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        const newsBookmarks = user.bookmarks.news.map(item => ({ type: 'news', contentId: item, _id: item._id }));
        const videoBookmarks = user.bookmarks.videos.map(item => ({ type: 'video', contentId: item, _id: item._id }));

        const allBookmarks = [...newsBookmarks, ...videoBookmarks];
        
        res.json({ success: true, data: { bookmarks: allBookmarks } });
    } catch (error) {
        next(error);
    }
});

// @route   POST /api/user/bookmarks
// @desc    Add a bookmark
// @access  Private
router.post('/bookmarks', [
    body('contentId').isMongoId(),
    body('type').isIn(['news', 'video'])
], handleValidationErrors, async (req, res, next) => {
    try {
        const { contentId, type } = req.body;
        const user = await User.findById(req.user.userId);
        
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        const bookmarkPath = `bookmarks.${type}s`; // bookmarks.news or bookmarks.videos
        
        if (!user.bookmarks[type + 's'].includes(contentId)) {
            await user.updateOne({ $addToSet: { [bookmarkPath]: contentId } });
        }

        res.status(201).json({ success: true, message: 'Bookmark added' });
    } catch (error) {
        next(error);
    }
});

// @route   DELETE /api/user/bookmarks/:contentId
// @desc    Remove a bookmark
// @access  Private
router.delete('/bookmarks/:contentId', async (req, res, next) => {
    try {
        const { contentId } = req.params;
        const user = await User.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        // Pull from both arrays, as we don't know the type from the URL
        await user.updateOne({ 
            $pull: { 
                'bookmarks.news': contentId,
                'bookmarks.videos': contentId 
            }
        });

        res.json({ success: true, message: 'Bookmark removed' });
    } catch (error) {
        next(error);
    }
});


module.exports = router;
