const express = require('express');
const { body, query, validationResult } = require('express-validator');
const mongoose = require('mongoose');
const Video = require('../models/Video');
const { authMiddleware, adminMiddleware, optionalAuthMiddleware } = require('../middleware/auth');
const router = express.Router();

const validateVideo = [
  body('title').trim().isLength({ min: 5, max: 200 }).withMessage('Title must be between 5 and 200 characters'),
  body('youtubeUrl').isURL().withMessage('Please provide a valid YouTube URL'),
  body('category').isIn(['News', 'Analysis', 'Interview', 'Documentary', 'Live', 'Entertainment']).withMessage('Invalid category'),
  body('status').optional().isIn(['published', 'draft']).withMessage('Status must be either published or draft'),
];

// THIS WAS MISSING
const validateQuery = [
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
    query('category').optional().isIn(['News', 'Analysis', 'Interview', 'Documentary', 'Live', 'Entertainment']),
    query('status').optional().isIn(['published', 'draft', 'all']),
    query('search').optional().trim(),
];



const extractYouTubeId = (url) => {
    const patterns = [
      /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/,
    ];
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }
    return null;
};

const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
    }
    next();
};

// --- API Routes ---

// GET all videos
router.get('/', optionalAuthMiddleware, async (req, res, next) => {
    try {
      const { page = 1, limit = 10, category, status, search, sort = 'createdAt', order = 'desc' } = req.query;
  
      let query = {};
      
      if (req.user && ['admin', 'super_admin'].includes(req.user.role)) {
          if (status && status !== 'all') query.status = status;
      } else {
          query.status = 'published';
      }
  
      if (category && category !== 'all') query.category = category;
      if (search) query.$text = { $search: search };
  
      const skip = (page - 1) * limit;
      const sortObj = { [sort]: order === 'desc' ? -1 : 1 };
  
      const [videos, total] = await Promise.all([
        Video.find(query).sort(sortObj).skip(skip).limit(limit).populate('createdBy', 'name').lean(),
        Video.countDocuments(query)
      ]);
  
      res.json({
        success: true,
        data: {
          videos,
          pagination: { currentPage: page, totalPages: Math.ceil(total / limit), totalVideos: total }
        }
      });
  
    } catch (error) {
      next(error);
    }
});
  
// GET a single video by ID
router.get('/:id', optionalAuthMiddleware, async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid video ID' });
        }
        const video = await Video.findById(id).populate('createdBy', 'name').lean();
        if (!video) {
            return res.status(404).json({ success: false, message: 'Video not found' });
        }
        if (video.status === 'draft' && (!req.user || !['admin', 'super_admin'].includes(req.user.role))) {
            return res.status(403).json({ success: false, message: 'You do not have permission to view this video.' });
        }
        res.json({ success: true, data: { video } });
    } catch (error) {
        next(error);
    }
});

  // @route   GET /api/videos/featured
  // @desc    Get featured videos
  // @access  Public
  router.get('/featured', async (req, res, next) => {
    try {
      const { limit = 5 } = req.query;

      const videos = await Video.find({ status: 'published', featured: true })
        .sort({ createdAt: -1 })
        .limit(parseInt(limit))
        .populate('createdBy', 'name email')
        .lean();

      res.json({
        success: true,
        data: { videos }
      });

    } catch (error) {
      next(error);
    }
  });

  // @route   GET /api/videos/trending
  // @desc    Get trending videos
  // @access  Public
  router.get('/trending', async (req, res, next) => {
    try {
      const { limit = 10 } = req.query;

      const videos = await Video.find({ status: 'published' })
        .sort({ views: -1, createdAt: -1 })
        .limit(parseInt(limit))
        .populate('createdBy', 'name email')
        .lean();

      res.json({
        success: true,
        data: { videos }
      });

    } catch (error) {
      next(error);
    }
  });

  // @route   GET /api/videos/search
  // @desc    Search videos
  // @access  Public
  router.get('/search', [
    query('q').isLength({ min: 2 }).withMessage('Search query must be at least 2 characters')
  ], async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: errors.array()
        });
      }

      const { q, limit = 10, page = 1 } = req.query;
      const skip = (parseInt(page) - 1) * parseInt(limit);

      const videos = await Video.find({ $text: { $search: q }, status: 'published' })
        .skip(skip)
        .limit(parseInt(limit))
        .populate('createdBy', 'name email')
        .lean();

      res.json({
        success: true,
        data: { 
          videos,
          query: q,
          total: videos.length
        }
      });

    } catch (error) {
      next(error)
    }
  });

  // Protected admin routes
  router.use(authMiddleware);
  router.use(adminMiddleware);
  // @route   POST /api/videos/fetch-youtube-data
  // @desc    Fetch video data from YouTube URL
  // @access  Private (Admin only)
  router.post('/fetch-youtube-data', authMiddleware, adminMiddleware, [ body('youtubeUrl').isURL().withMessage('A valid YouTube URL is required') ], handleValidationErrors, async (req, res, next) => {
      try {
        const { youtubeUrl } = req.body;
        const youtubeId = extractYouTubeId(youtubeUrl);
        if (!youtubeId) {
          return res.status(400).json({ success: false, message: 'Could not extract a valid YouTube ID from the URL.' });
        }
        // Mocking YouTube API response for demonstration
        const mockVideoData = {
          title: `Sample Title for video ID ${youtubeId}`,
          description: `This is a sample description fetched for a video.`,
          thumbnailUrl: `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`,
          duration: `${Math.floor(Math.random() * 50 + 5)}:${String(Math.floor(Math.random() * 60)).padStart(2, '0')}`,
        };
        res.json({ success: true, message: 'Video data fetched successfully', data: { ...mockVideoData, youtubeId }});
      } catch (error) {
        next(error);
      }
  });

  // @route   POST /api/videos
  // @desc    Create new video
  // @access  Private (Admin only)
  router.post('/', authMiddleware, adminMiddleware, validateVideo, handleValidationErrors, async (req, res, next) => {
      try {
          const youtubeId = extractYouTubeId(req.body.youtubeUrl);
          if (!youtubeId) {
              return res.status(400).json({ success: false, message: 'Invalid YouTube URL provided.' });
          }
          const existingVideo = await Video.findOne({ youtubeId });
          if (existingVideo) {
              return res.status(409).json({ success: false, message: 'A video with this YouTube ID already exists.' });
          }
          const videoData = { ...req.body, youtubeId, createdBy: req.user.userId };
          const video = new Video(videoData);
          await video.save();
          await video.populate('createdBy', 'name');
          res.status(201).json({ success: true, message: 'Video created successfully', data: { video } });
      } catch(error) {
          next(error);
      }
  });
  // @route   PUT /api/videos/:id
  // @desc    Update video
  // @access  Private (Admin only)
  router.put('/:id', authMiddleware, adminMiddleware, validateVideo, handleValidationErrors, async (req, res, next) => {
      try {
        validationResult(req).throw();
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
          return res.status(400).json({ success: false, message: 'Invalid video ID' });
        }

        const updateData = { ...req.body };
        if (updateData.youtubeUrl) {
            const youtubeId = extractYouTubeId(updateData.youtubeUrl);
            if (!youtubeId) {
                return res.status(400).json({ success: false, message: 'Invalid YouTube URL provided.' });
            }
            updateData.youtubeId = youtubeId;
        }
    
        const video = await Video.findByIdAndUpdate(id, updateData, { new: true, runValidators: true }).populate('createdBy', 'name');
        if (!video) {
          return res.status(404).json({ success: false, message: 'Video not found' });
        }
        res.json({ success: true, message: 'Video updated successfully', data: { video } });
      } catch (error) {
        next(error);
      }
    });

  // @route   DELETE /api/videos/:id
  // @desc    Delete video
  // @access  Private (Admin only)

  router.delete('/:id', async (req, res, next) => {
      try {
          const { id } = req.params;
          if (!mongoose.Types.ObjectId.isValid(id)) {
              return res.status(400).json({ success: false, message: 'Invalid video ID' });
          }
          const video = await Video.findByIdAndDelete(id);
          if (!video) {
              return res.status(404).json({ success: false, message: 'Video not found' });
          }
          res.json({ success: true, message: 'Video deleted successfully', data: { deletedId: id } });
      } catch(error) {
          next(error);
      }
  });


  // @route   POST /api/videos/:id/share
  // @desc    Increment share count
  // @access  Public
  router.post('/:id/share', async (req, res, next) => {
    try {
      const { id } = req.params;

      const video = await Video.findByIdAndUpdate(id, { $inc: { shares: 1 } }, { new: true });
      if (!video) {
        return res.status(404).json({
          success: false,
          message: 'Video not found'
        });
      }

      if (video.status !== 'published') {
        return res.status(403).json({
          success: false,
          message: 'Cannot share unpublished video'
        });
      }

      res.json({
        success: true,
        message: 'Share count updated',
        data: { shares: video.shares }
      });

    } catch (error) {
      next(error)
    }
  });

  // @route   POST /api/videos/:id/like
  // @desc    Increment like count
  // @access  Public
  router.post('/:id/like', async (req, res, next) => {
    try {
      const { id } = req.params;

      const video = await Video.findByIdAndUpdate(id, { $inc: { likes: 1 } }, { new: true });
      if (!video) {
        return res.status(404).json({
          success: false,
          message: 'Video not found'
        });
      }

      if (video.status !== 'published') {
        return res.status(403).json({
          success: false,
          message: 'Cannot like unpublished video'
        });
      }
      
      res.json({
        success: true,
        message: 'Like count updated',
        data: { likes: video.likes }
      });

    } catch (error) {
      next(error)
    }
  });

  // @route   GET /api/videos/category/:category
  // @desc    Get videos by category
  // @access  Public
  router.get('/category/:category', validateQuery, async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: errors.array()
        });
      }

      const { category } = req.params;
      const { page = 1, limit = 10 } = req.query;

      // Validate category
      const validCategories = ['News', 'Analysis', 'Interview', 'Documentary', 'Live', 'Entertainment'];
      if (!validCategories.includes(category)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category'
        });
      }

      const skip = (parseInt(page) - 1) * parseInt(limit);

      const [videos, total] = await Promise.all([
        Video.find({ category, status: 'published' })
          .skip(skip)
          .limit(parseInt(limit))
          .populate('createdBy', 'name email')
          .lean(),
        Video.countDocuments({ category, status: 'published' })
      ]);

      const totalPages = Math.ceil(total / parseInt(limit));

      res.json({
        success: true,
        data: {
          videos,
          category,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalVideos: total,
            hasNextPage: parseInt(page) < totalPages,
            hasPrevPage: parseInt(page) > 1,
            limit: parseInt(limit)
          }
        }
      });

    } catch (error) {
      next(error)
    }
  });

  module.exports = router;
