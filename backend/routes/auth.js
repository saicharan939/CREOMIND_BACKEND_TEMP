const express = require("express");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const User = require("../models/User");
const { authMiddleware } = require("../middleware/auth");
const router = express.Router();

// JWT Secret from environment variables
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRE = process.env.JWT_EXPIRE || "7d";

// Generate JWT Token
const generateToken = (user) => {
  return jwt.sign({ userId: user._id, role: user.role }, JWT_SECRET, {
    expiresIn: JWT_EXPIRE,
  });
};

// Validation middleware
const validateRegister = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage("Name must be between 2 and 50 characters"),
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("Please provide a valid email"),
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters long"),
  body("role")
    .optional()
    .isIn(["user", "admin"])
    .withMessage("Invalid role specified"),
];

const validateLogin = [
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("Please provide a valid email"),
  body("password").notEmpty().withMessage("Password is required"),
];

const validatePhoneOTP = [
  body("phone")
    .isMobilePhone()
    .withMessage("Please provide a valid phone number"),
  body("otp")
    .isLength({ min: 4, max: 6 })
    .isNumeric()
    .withMessage("Please provide a valid OTP"),
];

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public
router.post("/register", validateRegister, async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Validation failed",
          errors: errors.array(),
        });
    }

    const { name, email, password, phone, role = "user" } = req.body;

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res
        .status(409)
        .json({
          success: false,
          message: "User already exists with this email",
        });
    }

    const user = new User({ name, email, password, phone, role });
    await user.save();

    const token = generateToken(user);
    user.lastLogin = new Date();
    await user.save();

    // Omit sensitive data from the response
    const userResponse = user.toJSON();

    res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: { token, user: userResponse },
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post("/login", validateLogin, async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Validation failed",
          errors: errors.array(),
        });
    }

    const { email, password } = req.body;

    const user = await User.findOne({ email: email.toLowerCase() }).select(
      "+password"
    );
    if (!user) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid credentials" });
    }

    if (user.isLocked) {
      return res
        .status(423)
        .json({ success: false, message: "Account is temporarily locked." });
    }

    if (user.status !== "active") {
      return res
        .status(403)
        .json({ success: false, message: "Your account is not active." });
    }

    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      await user.incLoginAttempts();
      return res
        .status(401)
        .json({ success: false, message: "Invalid credentials" });
    }

    await user.resetLoginAttempts();

    const token = generateToken(user);

    user.lastLogin = new Date();
    user.analytics.lastActiveAt = new Date();
    await user.save();

    const userResponse = user.toJSON();

    res.json({
      success: true,
      message: "Login successful",
      data: { token, user: userResponse },
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/auth/phone-login
// @desc    Login with phone OTP
// @access  Public
router.post("/phone-login", validatePhoneOTP, async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: errors.array(),
      });
    }

    const { phone, otp } = req.body;

    // Mock OTP verification (replace with real SMS service)
    const validOTP = "1234"; // In production, this would be generated and sent via SMS
    if (otp !== validOTP) {
      return res.status(401).json({
        success: false,
        message: "Invalid OTP",
      });
    }

    // Find or create user with phone number
    let user = await User.findOne({ phone });
    if (!user) {
      // Create new user with phone
      user = new User({
        name: `User ${phone.slice(-4)}`,
        email: `${phone}@temp.com`, // Temporary email
        password: Math.random().toString(36).slice(-8), // Random password
        phone,
        phoneVerified: true,
      });
      await user.save();
    }

    // Check if account is active
    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "Account is not active. Please contact support.",
      });
    }

    // Generate token
    const token = generateToken(user._id);

    // Update last login
    user.lastLogin = new Date();
    user.phoneVerified = true;
    user.analytics.lastActiveAt = new Date();
    await user.save();

    res.json({
      success: true,
      message: "Phone login successful",
      data: {
        token,
        user: {
          id: user._id,
          name: user.name,
          phone: user.phone,
          role: user.role,
          status: user.status,
          phoneVerified: user.phoneVerified,
        },
      },
    });
  } catch (error) {
    console.error("Phone login error:", error);
    res.status(500).json({
      success: false,
      message: "Server error during phone login",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// @route   POST /api/auth/change-password
// @desc    Change password for a logged-in user
// @access  Private (User must be logged in)
router.post("/change-password", authMiddleware, async (req, res, next) => {
  try {
    const { oldPassword, newPassword } = req.body;

    // If old or new password is missing, return an error
    if (!oldPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Both old and new password are required.",
      });
    }

    // Find the user by ID and include password for comparison
    const user = await User.findById(req.user.userId).select("+password");

    // If user not found
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    // Check if the old password is correct
    const isMatch = await user.comparePassword(oldPassword);
    if (!isMatch) {
      return res
        .status(401)
        .json({ success: false, message: "Old password is incorrect." });
    }

    // Set the new password (pre-save middleware will hash it automatically)
    user.password = newPassword;
    await user.save();

    res.json({ success: true, message: "Password changed successfully." });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/auth/send-otp
// @desc    Send OTP to phone number
// @access  Public
router.post(
  "/send-otp",
  [
    body("phone")
      .isMobilePhone()
      .withMessage("Please provide a valid phone number"),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: errors.array(),
        });
      }

      const { phone } = req.body;

      // Mock OTP generation and sending
      const otp = Math.floor(1000 + Math.random() * 9000).toString();

      // In production, integrate with SMS service like Twilio, AWS SNS, etc.
      console.log(`OTP for ${phone}: ${otp}`);

      // Store OTP in cache/database with expiration (implement as needed)
      // For demo purposes, we'll just return success

      res.json({
        success: true,
        message: "OTP sent successfully",
        data: {
          phone,
          // In production, don't send OTP in response
          otp: process.env.NODE_ENV === "development" ? otp : undefined,
        },
      });
    } catch (error) {
      console.error("Send OTP error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to send OTP",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  }
);

// @route   GET /api/auth/me
// @desc    Get current user profile
// @access  Private
router.get("/me", authMiddleware, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId).populate(
      "bookmarks.news bookmarks.videos"
    );

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    user.analytics.lastActiveAt = new Date();
    await user.save();

    res.json({ success: true, data: { user: user.toJSON() } });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/auth/guest
// @desc    Create guest session
// @access  Public
router.post("/guest", async (req, res) => {
  try {
    const { deviceInfo } = req.body;

    // Create temporary guest user
    const guestUser = {
      id: `guest_${Date.now()}`,
      name: "Guest User",
      role: "guest",
      preferences: {
        language: "en",
        theme: "auto",
        fontSize: "medium",
      },
    };

    // Generate temporary token (shorter expiration)
    const token = jwt.sign(
      { userId: guestUser.id, isGuest: true },
      JWT_SECRET,
      { expiresIn: "24h" }
    );

    res.json({
      success: true,
      message: "Guest session created",
      data: {
        token,
        user: guestUser,
      },
    });
  } catch (error) {
    console.error("Guest login error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to create guest session",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});
// @route   POST /api/auth/logout
// @desc    Logout user (client-side token removal)
// @access  Private
router.post("/logout", authMiddleware, (req, res) => {
  res.json({ success: true, message: "Logged out successfully" });
});

module.exports = router;
