/** @type {import('next').NextConfig} */
const dotenv = require('dotenv');
dotenv.config();

const nextConfig = {
  // The default bottom-left badge covers the sidebar's Apply button.
  devIndicators: {position: 'bottom-right'}
}

module.exports = nextConfig
