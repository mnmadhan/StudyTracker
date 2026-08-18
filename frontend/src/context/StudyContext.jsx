// src/context/StudyContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const StudyContext = createContext();

const STORAGE_KEY = 'custom_study_roadmap';

export const StudyProvider = ({ children }) => {
  const [phases, setPhases] = useState([]);
  const [loading, setLoading] = useState(true);

  // Load phases from localStorage
  useEffect(() => {
    const loadPhases = () => {
      try {
        const storedPhases = localStorage.getItem(STORAGE_KEY);
        if (storedPhases) {
          setPhases(JSON.parse(storedPhases));
        } else {
          // Initialize with empty array
          setPhases([]);
        }
      } catch (error) {
        console.error('Error loading phases:', error);
        setPhases([]);
      } finally {
        setLoading(false);
      }
    };

    loadPhases();
  }, []);

  // Save phases to localStorage
  const savePhases = useCallback((updatedPhases) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedPhases));
      setPhases(updatedPhases);
    } catch (error) {
      console.error('Error saving phases:', error);
    }
  }, []);

  // Add new phase
  const addPhase = (phaseData) => {
    const newPhase = {
      id: Date.now().toString(),
      title: phaseData.title,
      duration: phaseData.duration || 'Not specified',
      description: phaseData.description || '',
      topics: [],
      projects: [],
      completed: false,
      createdAt: new Date().toISOString()
    };
    
    const updatedPhases = [...phases, newPhase];
    savePhases(updatedPhases);
  };

  // Update phase
  const updatePhase = (phaseId, updatedData) => {
    const updatedPhases = phases.map(phase =>
      phase.id === phaseId ? { ...phase, ...updatedData } : phase
    );
    savePhases(updatedPhases);
  };

  // Delete phase
  const deletePhase = (phaseId) => {
    const updatedPhases = phases.filter(phase => phase.id !== phaseId);
    savePhases(updatedPhases);
  };

  // Add topic to phase
  const addTopic = (phaseId, topicTitle) => {
    const updatedPhases = phases.map(phase => {
      if (phase.id === phaseId) {
        const newTopic = {
          id: Date.now().toString(),
          title: topicTitle,
          completed: false,
          notes: '',
          resources: []
        };
        return {
          ...phase,
          topics: [...phase.topics, newTopic]
        };
      }
      return phase;
    });
    savePhases(updatedPhases);
  };

  // Update topic
  const updateTopic = (phaseId, topicId, updates) => {
    const updatedPhases = phases.map(phase => {
      if (phase.id === phaseId) {
        const updatedTopics = phase.topics.map(topic =>
          topic.id === topicId ? { ...topic, ...updates } : topic
        );
        return { ...phase, topics: updatedTopics };
      }
      return phase;
    });
    savePhases(updatedPhases);
  };

  // Delete topic
  const deleteTopic = (phaseId, topicId) => {
    const updatedPhases = phases.map(phase => {
      if (phase.id === phaseId) {
        return {
          ...phase,
          topics: phase.topics.filter(topic => topic.id !== topicId)
        };
      }
      return phase;
    });
    savePhases(updatedPhases);
  };

  // Add project to phase
  const addProject = (phaseId, projectTitle) => {
    const updatedPhases = phases.map(phase => {
      if (phase.id === phaseId) {
        const newProject = {
          id: Date.now().toString(),
          title: projectTitle,
          completed: false,
          notes: '',
          repo: ''
        };
        return {
          ...phase,
          projects: [...phase.projects, newProject]
        };
      }
      return phase;
    });
    savePhases(updatedPhases);
  };

  // Update project
  const updateProject = (phaseId, projectId, updates) => {
    const updatedPhases = phases.map(phase => {
      if (phase.id === phaseId) {
        const updatedProjects = phase.projects.map(project =>
          project.id === projectId ? { ...project, ...updates } : project
        );
        return { ...phase, projects: updatedProjects };
      }
      return phase;
    });
    savePhases(updatedPhases);
  };

  // Delete project
  const deleteProject = (phaseId, projectId) => {
    const updatedPhases = phases.map(phase => {
      if (phase.id === phaseId) {
        return {
          ...phase,
          projects: phase.projects.filter(project => project.id !== projectId)
        };
      }
      return phase;
    });
    savePhases(updatedPhases);
  };

  // Calculate phase progress
  const getPhaseProgress = (phase) => {
    const totalTopics = phase.topics.length;
    const totalProjects = phase.projects.length;
    const totalItems = totalTopics + totalProjects;
    
    if (totalItems === 0) return 0;
    
    const completedTopics = phase.topics.filter(t => t.completed).length;
    const completedProjects = phase.projects.filter(p => p.completed).length;
    const completedItems = completedTopics + completedProjects;
    
    return Math.round((completedItems / totalItems) * 100);
  };

  // Calculate overall progress
  const getOverallProgress = useCallback(() => {
    if (phases.length === 0) return 0;
    
    let totalItems = 0;
    let completedItems = 0;
    
    phases.forEach(phase => {
      totalItems += phase.topics.length + phase.projects.length;
      completedItems += phase.topics.filter(t => t.completed).length;
      completedItems += phase.projects.filter(p => p.completed).length;
    });
    
    if (totalItems === 0) return 0;
    return Math.round((completedItems / totalItems) * 100);
  }, [phases]);

  // Get total stats
  const getStats = useCallback(() => {
    let totalPhases = phases.length;
    let totalTopics = 0;
    let totalProjects = 0;
    let completedTopics = 0;
    let completedProjects = 0;
    
    phases.forEach(phase => {
      totalTopics += phase.topics.length;
      totalProjects += phase.projects.length;
      completedTopics += phase.topics.filter(t => t.completed).length;
      completedProjects += phase.projects.filter(p => p.completed).length;
    });
    
    return {
      totalPhases,
      totalTopics,
      totalProjects,
      completedTopics,
      completedProjects,
      totalItems: totalTopics + totalProjects,
      completedItems: completedTopics + completedProjects
    };
  }, [phases]);

  // Get motivational message
  const getMotivationalMessage = useCallback(() => {
    const progress = getOverallProgress();
    const stats = getStats();
    
    if (stats.totalItems === 0) {
      return "Start your learning journey by adding phases and topics! 🚀";
    }
    if (progress === 100) {
      return "Congratulations! You've completed everything! 🎉 You're a master!";
    }
    if (progress >= 75) {
      return "Almost there! The finish line is in sight! 💪 Keep pushing!";
    }
    if (progress >= 50) {
      return "Halfway there! You're making excellent progress! 🌟";
    }
    if (progress >= 25) {
      return "Great start! Keep building momentum! 📚";
    }
    if (stats.completedItems > 0) {
      return "Every topic learned is a step forward! Keep going! ✨";
    }
    return "Time to start your learning adventure! You've got this! 🎯";
  }, [getOverallProgress, getStats]);

  const value = {
    phases,
    loading,
    addPhase,
    updatePhase,
    deletePhase,
    addTopic,
    updateTopic,
    deleteTopic,
    addProject,
    updateProject,
    deleteProject,
    getPhaseProgress,
    getOverallProgress,
    getStats,
    getMotivationalMessage
  };

  return (
    <StudyContext.Provider value={value}>
      {children}
    </StudyContext.Provider>
  );
};

export const useStudy = () => {
  const context = useContext(StudyContext);
  if (!context) {
    throw new Error('useStudy must be used within a StudyProvider');
  }
  return context;
};