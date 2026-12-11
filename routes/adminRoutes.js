const express = require('express');
const {
  getAllUsers,
  getAllNotes,
  updateUserRole,
  getEvents,
} = require('../controllers/adminController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(verifyToken, authorizeRoles('admin'));

router.get('/users', getAllUsers);
router.get('/notes', getAllNotes);
router.patch('/users/:id/role', updateUserRole);
router.get('/events', getEvents);

module.exports = router;
