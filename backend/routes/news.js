const express = require('express');
const mongoose = require('mongoose');
const { body, query, param, validationResult } = require('express-validator');
const News = require('../models/News');
const { authMiddleware, adminMiddleware, optionalAuthMiddleware } = require('../middleware/auth');
const router = express.Router();

// --- Validation Middleware ---
const validateNews = [
    body('title').trim().isLength({ min: 5, max: 200 }).withMessage('Title must be between 5 and 200 characters'),
    body('summary').trim().isLength({ min: 10, max: 500 }).withMessage('Summary must be between 10 and 500 characters'),
    body('content').trim().isLength({ min: 50 }).withMessage('Content must be at least 50 characters long'),
    body('category').isIn(['Politics', 'Technology', 'Sports', 'Entertainment', 'Business', 'Health']).withMessage('Invalid category'),
    body('imageUrl').optional({ checkFalsy: true }).isURL().withMessage('Image URL must be a valid URL'),
    body('status').optional().isIn(['published', 'draft']).withMessage('Status must be either published or draft'),
];

const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
    }
    next();
};


// --- API Routes ---

// GET all news articles
router.get('/', optionalAuthMiddleware, async (req, res, next) => {
    try {
        const { page = 1, limit = 10, category, status, search, sort = 'createdAt', order = 'desc' } = req.query;
        let queryOptions = {};

        // Handle status based on user role
        if (req.user && ['admin', 'super_admin'].includes(req.user.role)) {
            if (status && status !== 'all') queryOptions.status = status;
        } else {
            queryOptions.status = 'published';
        }

        if (category && category !== 'all') {
            queryOptions.category = category;
        }

        if (search) {
            queryOptions.$text = { $search: search };
        }

        const skip = (page - 1) * limit;
        const sortObj = { [sort]: order === 'desc' ? -1 : 1 };

        const [articles, total] = await Promise.all([
            News.find(queryOptions).sort(sortObj).skip(skip).limit(parseInt(limit)).populate('createdBy', 'name').lean(),
            News.countDocuments(queryOptions),
        ]);

        res.json({
            success: true,
            data: {
                articles,
                pagination: { currentPage: parseInt(page), totalPages: Math.ceil(total / limit), totalArticles: total },
            },
        });
    } catch (error) {
        next(error);
    }
});

// GET trending news
router.get('/trending', async (req, res, next) => {
    try {
        const articles = await News.find({ status: 'published' })
            .sort({ views: -1, createdAt: -1 })
            .limit(10)
            .lean();
        res.json({ success: true, data: { articles } });
    } catch (error) {
        next(error);
    }
});

// ** NEW ** GET news by category
router.get('/category/:category', [
    param('category').isIn(['Politics', 'Technology', 'Sports', 'Entertainment', 'Business', 'Health']).withMessage('Invalid category'),
], handleValidationErrors, async (req, res, next) => {
    try {
        const { category } = req.params;
        const { page = 1, limit = 10 } = req.query;
        const skip = (page - 1) * limit;

        const [articles, total] = await Promise.all([
            News.find({ category, status: 'published' }).sort({ createdAt: -1 }).skip(skip).limit(parseInt(limit)).populate('createdBy', 'name').lean(),
            News.countDocuments({ category, status: 'published' }),
        ]);

        res.json({
            success: true,
            data: {
                articles,
                pagination: { currentPage: parseInt(page), totalPages: Math.ceil(total / limit), totalArticles: total },
            },
        });
    } catch (error) {
        next(error);
    }
});


// GET a single news article by ID
router.get('/:id', optionalAuthMiddleware, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid news ID' });
        }

        const article = await News.findById(id).populate('createdBy', 'name').lean();
        if (!article) {
            return res.status(404).json({ success: false, message: 'News article not found' });
        }

        if (article.status !== 'published' && (!req.user || !['admin', 'super_admin'].includes(req.user.role))) {
            return res.status(403).json({ success: false, message: 'You do not have permission to view this article.' });
        }

        res.json({ success: true, data: { article } });
    } catch (error) {
        next(error);
    }
});

// ** NEW ** POST like an article
router.post('/:id/like', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid article ID' });
        }
        const article = await News.findOneAndUpdate({ _id: id, status: 'published' }, { $inc: { likes: 1 } }, { new: true });
        if (!article) {
            return res.status(404).json({ success: false, message: 'Published article not found' });
        }
        res.json({ success: true, message: 'Like count updated', data: { likes: article.likes } });
    } catch (error) {
        next(error);
    }
});

// ** NEW ** POST share an article
router.post('/:id/share', async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid article ID' });
        }
        const article = await News.findOneAndUpdate({ _id: id, status: 'published' }, { $inc: { shares: 1 } }, { new: true });
        if (!article) {
            return res.status(404).json({ success: false, message: 'Published article not found' });
        }
        res.json({ success: true, message: 'Share count updated', data: { shares: article.shares } });
    } catch (error) {
        next(error);
    }
});


// --- Admin-only Routes ---

// POST create a new article
router.post('/', authMiddleware, adminMiddleware, validateNews, handleValidationErrors, async (req, res, next) => {
    try {
        const articleData = { ...req.body, createdBy: req.user.userId };
        const article = new News(articleData);
        await article.save();
        await article.populate('createdBy', 'name');
    
        res.status(201).json({
          success: true,
          message: 'Article created successfully',
          data: { article },
        });
      } catch (error) {
        next(error)
      }
});

// PUT update an article
router.put('/:id', authMiddleware, adminMiddleware, validateNews, handleValidationErrors, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid article ID' });
        }
    
        const article = await News.findByIdAndUpdate(id, req.body, {
            new: true,
            runValidators: true,
        }).populate('createdBy', 'name');
    
        if (!article) {
            return res.status(404).json({ success: false, message: 'Article not found' });
        }
    
        res.json({
            success: true,
            message: 'Article updated successfully',
            data: { article },
        });
    } catch (error) {
        next(error)
    }
});

// DELETE an article
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid news ID' });
        }
        const article = await News.findByIdAndDelete(id);
        if (!article) {
            return res.status(404).json({ success: false, message: 'News article not found' });
        }
        res.json({ success: true, message: 'Article deleted successfully', data: { deletedId: id } });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
