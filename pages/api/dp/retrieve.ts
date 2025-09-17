import { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import path from 'path';
import connectDB from '../../../lib/database';
import User from '../../../lib/models/User';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { userId, fileName, imageUrl } = req.query;
    
    console.log('DP retrieve request:', { userId, fileName, imageUrl });

    // Check if any parameter is provided
    if (!userId && !fileName && !imageUrl) {
      return res.status(400).json({ 
        error: 'Either userId, fileName, or imageUrl query parameter is required' 
      });
    }

    let targetUserId = userId as string;
    let targetFileName = fileName as string;

    // If imageUrl is provided, extract userId and fileName from it
    if (imageUrl && !userId && !fileName) {
      const url = imageUrl as string;
      const urlParts = url.split('/');
      const dpIndex = urlParts.findIndex(part => part === 'dp');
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

    // If fileName is not provided, try to find the latest DP for the user
    if (!targetFileName) {
      const dpDir = path.join(process.cwd(), 'public', 'assets', 'dp', targetUserId);
      
      if (!fs.existsSync(dpDir)) {
        return res.status(404).json({
          success: false,
          message: 'No DP found for this user',
          data: {
            userId: targetUserId,
            message: 'User has no display picture uploaded'
          }
        });
      }

      // Get all files in the user's DP directory
      const files = fs.readdirSync(dpDir);
      if (files.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'No DP found for this user',
          data: {
            userId: targetUserId,
            message: 'User has no display picture uploaded'
          }
        });
      }

      // Sort files by creation time (newest first) and get the latest
      const fileStats = files.map(fileName => {
        const filePath = path.join(dpDir, fileName);
        const stats = fs.statSync(filePath);
        return { fileName, stats };
      });

      fileStats.sort((a, b) => b.stats.birthtime.getTime() - a.stats.birthtime.getTime());
      targetFileName = fileStats[0].fileName;
    }

    // Construct file path
    const filePath = path.join(process.cwd(), 'public', 'assets', 'dp', targetUserId, targetFileName);
    
    // Check if file exists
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

    // Get file stats
    const stats = fs.statSync(filePath);
    const publicUrl = `/assets/dp/${targetUserId}/${targetFileName}`;
    const fileExtension = path.extname(targetFileName).substring(1);

    // Try to get user info from database
    let userInfo = null;
    try {
      await connectDB();
      const user = await User.findById(targetUserId);
      if (user) {
        userInfo = {
          username: user.username,
          email: user.email,
          avatar: user.avatar
        };
      }
    } catch (dbError) {
      console.log('Could not fetch user info from database:', dbError);
    }

    res.status(200).json({
      success: true,
      message: 'DP retrieved successfully',
      data: {
        fileName: targetFileName,
        url: publicUrl,
        filePath: filePath,
        width: 400, // Default width for DP
        height: 400, // Default height for DP
        format: fileExtension,
        size: stats.size,
        createdAt: stats.birthtime,
        modifiedAt: stats.mtime,
        userId: targetUserId,
        userInfo: userInfo,
        storageType: 'local'
      }
    });

  } catch (error) {
    console.error('DP retrieve error:', error);
    
    res.status(500).json({ 
      error: 'Failed to retrieve DP',
      details: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString()
    });
  }
}
