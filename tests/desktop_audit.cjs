'use strict';
require('./browser-one-page.cjs').run('desktop').catch(error=>{console.error(error);process.exitCode=1;});
