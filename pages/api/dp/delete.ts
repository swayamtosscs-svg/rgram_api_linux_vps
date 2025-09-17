import { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import path from 'path';
import connectDB from '../../../lib/database';
import User from '../../../lib/models/User';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { fileName, imageUrl, userId, deleteAll } = req.body;
    
    console.log('DP delete request:', { fileName, imageUrl, userId, deleteAll });

    // Check if any parameter is provided
    if (!fileName && !imageUrl && !userId) {
      return res.status(400).json({ 
        error: 'Either fileName, imageUrl, or userId is required' 
      });
    }

    let targetUserId = userId;
    let targetFileName = fileName;

    // If imageUrl is provided, extract userId and fileName from it
    if (imageUrl && !userId && !fileName) {
      const url = imageUrl;
      const urlParts = url.split('/');
      const dpIndex = urlParts.findIndex((part: string) => part === 'dp');
      if (dpIndex !== -1 && dpIndex + 2 < urlParts.length) {
        targetUserId = urlParts[dpIndex + 1];
        targetFileName = urlParts[dpIndex + 2];
      } else {
        return res.status(400).json({ error: 'Invalid image URL format' });
      }
    }

    if (!targetUserId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const dpDir = path.join(process.cwd(), 'public', 'assets', 'dp', targetUserId);
    
    // Check if user's DP directory exists
    if (!fs.existsSync(dpDir)) {
      return res.status(404).json({
        success: false,
        message: 'No DP found for this user',
        data: {
          userId: targetUserId,
          message: 'User has no display picture to delete'
        }
      });
    }

    let deletedFiles = [];
    let deletedCount = 0;

    if (deleteAll || !targetFileName) {
      // Delete all DP files for the user
      const files = fs.readdirSync(dpDir);
      
      if (files.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'No DP found for this user',
          data: {
            userId: targetUserId,
            message: 'User has no display picture to delete'
          }
        });
      }

      // Delete all files
      for (const file of files) {
        const filePath = path.join(dpDir, file);
        try {
          fs.unlinkSync(filePath);
          deletedFiles.push(file);
          deletedCount++;
        } catch (fileError) {
          console.error(`Error deleting file ${file}:`, fileError);
        }
      }

      // Try to remove the empty directory
      try {
        fs.rmdirSync(dpDir);
      } catch (dirError) {
        console.log('Could not remove directory (may not be empty):', dirError);
      }

    } else {
      // Delete specific file
      const filePath = path.join(dpDir, targetFileName);
      
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({
          success: false,
          message: 'DP file not found',
          data: {
            userId: targetUserId,
            fileName: targetFileName,
            message: 'The specified display picture file does not exist'
          }
        });
      }

      try {
        fs.unlinkSync(filePath);
        deletedFiles.push(targetFileName);
        deletedCount = 1;
      } catch (fileError) {
        console.error(`Error deleting file ${targetFileName}:`, fileError);
        return res.status(500).json({
          success: false,
          message: 'Failed to delete DP file',
          data: {
            userId: targetUserId,
            fileName: targetFileName,
            error: fileError instanceof Error ? fileError.message : 'Unknown error'
          }
        });
      }

      // Check if directory is empty and remove it
      try {
        const remainingFiles = fs.readdirSync(dpDir);
        if (remainingFiles.length === 0) {
          fs.rmdirSync(dpDir);
        }
      } catch (dirError) {
        console.log('Could not remove directory:', dirError);
      }
    }

    // Update user's avatar in database if user exists
    let userUpdated = false;
    let userInfo = null;
    try {
      await connectDB();
      const user = await User.findById(targetUserId);
      if (user) {
        user.avatar = ''; // Clear avatar reference
        await user.save();
        userUpdated = true;
        userInfo = {
          username: user.username,
          email: user.email,
          fullName: user.fullName
        };
        console.log(`✅ Cleared avatar for user ${targetUserId}`);
      } else {
        console.log(`⚠️ User ${targetUserId} not found in database`);
      }
    } catch (dbError) {
      console.error('❌ Could not update user avatar in database:', dbError);
      // Continue with response even if DB update fails
    }

    res.status(200).json({
      success: true,
      message: `DP deleted successfully (${deletedCount} file${deletedCount > 1 ? 's' : ''} removed)`,
      data: {
        deletedFiles: deletedFiles,
        deletedCount: deletedCount,
        userId: targetUserId,
        deletedAt: new Date(),
        storageType: 'local',
        userUpdated: userUpdated,
        userInfo: userInfo
      }
    });

  } catch (error) {
    console.error('DP delete error:', error);
    res.status(500).json({ 
      error: 'Failed to delete DP',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
}
